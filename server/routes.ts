import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { isAzureConfigured } from "./services/blobStorage";
import { storage } from "./storage";
import { generateToken, hashPassword, comparePassword, requireAuth, requireRole } from "./auth";
import multer from "multer";
import path from "path";
import fs from "fs";
import mime from "mime-types";
import { generateKokoroAudioOffThread } from "./services/kokoroService";
import {
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  ACCESSIBILITY_PRESETS,
  adaptRequestSchema,
  reviewAdaptationSchema,
  examCoachEvaluateSchema,
  deriveFormatStatuses,
  deriveReadyFormats,
  type SupportedLanguage,
  type CanonicalLessonGraph,
  type LanguageAdaptation,
  type OfflineStudyBundle,
} from "@shared/lessonContract";
import {
  getAIRouterConfig,
  extractCanonicalLesson,
  buildSamplePhysiologyGraph,
  adaptLessonToLanguage,
  generateExamCoachQuestions,
  evaluateExamCoachAnswer,
  synthesizeIndicAudio,
} from "./services/aiRouter";
import {
  enqueueContentIngestion,
  enqueueJobRetry,
} from "./services/conversionWorker";

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(process.cwd(), "uploads");
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function sanitizeUser(user: any) {
  const { passwordHash, ...rest } = user;
  return rest;
}

function stripAssessmentAnswersForStudent(assessment: any, submission?: any) {
  if (!assessment) return assessment;
  const allowAnswers = submission?.status === "graded";
  if (allowAnswers || !Array.isArray(assessment.questions)) return assessment;
  return {
    ...assessment,
    questions: assessment.questions.map((q: any) => {
      const { correctAnswers, ...safeQuestion } = q || {};
      return safeQuestion;
    }),
  };
}

async function patchAvailableFormats(
  contentId: string,
  formatKey: string,
  filePath: string,
  status: string
) {
  try {
    const item = await storage.getContentItem(contentId);
    if (!item) return;
    const existing = (item.availableFormats as Record<string, any>) || {};
    const updated = {
      ...existing,
      [formatKey]: { path: filePath, status }
    };
    await storage.updateContentItem(contentId, { availableFormats: updated });
  } catch (e) {
    console.error(`[patchAvailableFormats] Failed for ${contentId}/${formatKey}:`, e);
  }
}

async function enrichCourseOffering(co: any) {
  const course = await storage.getCourse(co.courseId);
  const teacherIds = ((co.teachers as any[]) || []).map((t: any) => t.teacherId);
  const teacherUsers = await Promise.all(teacherIds.map((tid: string) => storage.getUser(tid)));
  return {
    ...co,
    course: course || { id: co.courseId, code: "", name: "Unknown Course", description: "", prerequisites: [] },
    teachers: teacherUsers.filter(Boolean).map(sanitizeUser),
  };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  app.get("/api/health", async (_req: Request, res: Response) => {
    const storageMode = isAzureConfigured() ? "azure" : "local";
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ status: "ok", services: { db: "connected", storage: storageMode } });
    } catch (error: any) {
      res.status(503).json({
        status: "error",
        services: { db: "disconnected", storage: storageMode },
        message: error?.message || "Database unavailable",
      });
    }
  });

  app.get('/api/content/file/uploads/converted/:contentId/:filename',
    requireAuth,
    (req: Request, res: Response) => {
      const { contentId, filename } = req.params as { contentId: string, filename: string };

      // Security: validate contentId (supports UUIDs and seeded/curated IDs) and filename without path traversal
      const safeContentId = /^[a-zA-Z0-9_-]{1,80}$/;
      const safeFilename = /^[a-zA-Z0-9._-]+$/;

      if (!safeContentId.test(contentId) || !safeFilename.test(filename) || filename.includes("..")) {
        return res.status(400).json({ error: 'Invalid file path' });
      }

      const baseDir = path.resolve(process.cwd(), 'uploads', 'converted');
      const filePath = path.resolve(baseDir, contentId, filename);
      if (!filePath.startsWith(baseDir + path.sep)) {
        return res.status(400).json({ error: 'Invalid file path' });
      }

      if (!fs.existsSync(filePath)) {
        console.error('[FileServe] File not found:', filePath);
        return res.status(404).json({ error: 'File not found on server' });
      }

      const mimeType = mime.lookup(filename) || 'application/octet-stream';

      // Security headers
      res.setHeader('Content-Type', mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');

      return res.sendFile(filePath);
    }
  );

  app.post("/api/auth/register", async (req: Request, res: Response) => {
    try {
      const { email, password, name } = req.body;
      if (!email || !password || !name) {
        return res.status(400).json({ message: "Email, password, and name are required" });
      }

      const existing = await storage.getUserByEmail(email);
      if (existing) {
        return res.status(409).json({ message: "Email already registered" });
      }

      const passwordHash = await hashPassword(password);
      // Public self-registration is strictly scoped to student accounts;
      // teacher and admin accounts must be provisioned by an admin via /api/admin/users.
      const user = await storage.createUser({
        email,
        passwordHash,
        name,
        role: "student",
      });

      const token = generateToken({ userId: user.id, email: user.email, role: user.role });
      res.status(201).json({ user: sanitizeUser(user), token });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
      }

      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      const valid = await comparePassword(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      await storage.updateUser(user.id, { lastLoginAt: new Date() });
      const token = generateToken({ userId: user.id, email: user.email, role: user.role });
      res.json({ user: sanitizeUser(user), token });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/auth/logout", (_req: Request, res: Response) => {
    res.clearCookie("refreshToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
    });
    res.json({ message: "Logged out successfully" });
  });

  app.get("/api/auth/me", requireAuth, async (req: Request, res: Response) => {
    try {
      const user = await storage.getUser(req.user!.userId);
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/users", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { role, search, status } = req.query;
      const userList = await storage.listUsers({
        role: role as string,
        search: search as string,
        status: status as string,
      });
      res.json(userList.map(sanitizeUser));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/users/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const targetId = req.params.id as string;
      if (req.user!.role === "student" && req.user!.userId !== targetId) {
        return res.status(403).json({ message: "You can only view your own profile" });
      }
      const user = await storage.getUser(targetId);
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/users/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const targetId = req.params.id as string;
      const isAdmin = req.user!.role === "admin";
      if (!isAdmin && req.user!.userId !== targetId) {
        return res.status(403).json({ message: "You can only update your own profile" });
      }

      let updatePayload: Record<string, any> = {};
      if (isAdmin) {
        const { passwordHash: _ignoredHash, ...rest } = req.body || {};
        updatePayload = rest;
      } else {
        const allowedKeys = [
          "name",
          "avatar",
          "disabilities",
          "preferences",
          "activeModules",
          "program",
          "year",
          "division",
          "profileCompleted",
        ];
        for (const key of allowedKeys) {
          if (req.body && key in req.body) {
            updatePayload[key] = req.body[key];
          }
        }
      }

      const user = await storage.updateUser(targetId, updatePayload);
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.put("/api/users/:id/accessibility-profile", requireAuth, async (req: Request, res: Response) => {
    try {
      const targetId = req.params.id as string;
      if (req.user!.role !== "admin" && req.user!.userId !== targetId) {
        return res.status(403).json({ message: "You can only update your own accessibility profile" });
      }

      const { disabilities = [], preferences, activeModules = [] } = req.body;
      const user = await storage.updateUser(targetId, {
        disabilities: Array.isArray(disabilities) ? disabilities : [],
        preferences,
        activeModules: Array.isArray(activeModules) ? activeModules : [],
        profileCompleted: true,
        profileSetupCompletedAt: new Date(),
      });
      if (!user) return res.status(404).json({ message: "User not found" });

      await storage.createAuditLog({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: "UPDATE_ACCESSIBILITY_PROFILE",
        targetId,
        targetType: "user",
        ipAddress: req.ip,
      });

      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/me/accessibility-profile", requireAuth, async (req: Request, res: Response) => {
    try {
      const user = await storage.getUser(req.user!.userId);
      if (!user) return res.status(404).json({ message: "User not found" });

      await storage.createAuditLog({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: "READ_ACCESSIBILITY_PROFILE",
        targetId: user.id,
        targetType: "user",
        ipAddress: req.ip,
      });

      res.json({
        disabilities: user.disabilities,
        preferences: user.preferences,
        activeModules: user.activeModules,
        profileCompleted: user.profileCompleted,
        profileSetupCompletedAt: user.profileSetupCompletedAt,
        firstLoginRequired: !user.profileCompleted,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/users/:id/deactivate", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const user = await storage.updateUser(id, { status: "inactive" });
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/users/:id/activate", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const user = await storage.updateUser(id, { status: "active" });
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/users/:id/reset-password", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const newPassword = req.body.password || "TempPass123!";
      const passwordHash = await hashPassword(newPassword);
      const user = await storage.updateUser(id, { passwordHash });
      if (!user) return res.status(404).json({ message: "User not found" });
      res.json({ message: "Password reset successful" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/institutes", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const inst = await storage.createInstitute(req.body);
      res.status(201).json(inst);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/institutes", requireAuth, async (_req: Request, res: Response) => {
    try {
      const list = await storage.listInstitutes();
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/institutes/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const inst = await storage.getInstitute(req.params.id as string);
      if (!inst) return res.status(404).json({ message: "Institute not found" });
      res.json(inst);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/institutes/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const inst = await storage.updateInstitute(id, req.body);
      if (!inst) return res.status(404).json({ message: "Institute not found" });
      res.json(inst);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── ADMIN USER MANAGEMENT ───────────────────────────────────────────────────
  app.get("/api/admin/users", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { role, search, status } = req.query;
      const userList = await storage.listUsers({
        role: role as string,
        search: search as string,
        status: status as string,
      });
      res.json(userList.map(sanitizeUser));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/users", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { name, email, password, role, program, year, division, disabilities, preferences } = req.body;
      if (!name || !email) {
        return res.status(400).json({ message: "Name and email are required" });
      }
      const existing = await storage.getUserByEmail(email);
      if (existing) {
        return res.status(409).json({ message: "A user with this email already exists" });
      }
      const pw = password || (Math.random().toString(36).slice(-10) + "A1!");
      const passwordHash = await hashPassword(pw);
      const user = await storage.createUser({
        name,
        email: email.toLowerCase(),
        role: role || "student",
        passwordHash,
        status: "active",
        instituteId: req.user?.instituteId ?? null,
        program: program || null,
        year: year ? parseInt(year) : null,
        division: division || null,
        disabilities: disabilities || [],
        preferences: preferences || { fontSize: 1.0, ttsSpeed: 1.0, extendedTimeMultiplier: 1.0, contrastMode: false },
      } as any);
      res.status(201).json(sanitizeUser(user));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── ENROLLMENTS ──────────────────────────────────────────────────────────────
  app.get("/api/enrollments", requireAuth, async (req: Request, res: Response) => {
    try {
      const { studentId, courseOfferingId } = req.query;
      const list = await storage.listEnrollments({
        studentId: studentId as string,
        courseOfferingId: courseOfferingId as string,
      });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/enrollment/bulk", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { courseOfferingId } = req.body;
      if (!courseOfferingId) {
        return res.status(400).json({ message: "courseOfferingId is required" });
      }
      const co = await storage.getCourseOffering(courseOfferingId);
      if (!co) return res.status(404).json({ message: "Course offering not found" });

      // Find active students in the same institute, respecting offering divisions when specified
      const allUsers = await storage.listUsers();
      const offeringDivs = Array.isArray(co.divisions)
        ? (co.divisions as string[]).map((d) => String(d).trim().toUpperCase()).filter(Boolean)
        : [];
      const instituteStudents = allUsers.filter((u: any) =>
        u.role === "student" && u.status === "active" && (!co.instituteId || u.instituteId === co.instituteId)
      );
      const divisionMatched = offeringDivs.length > 0
        ? instituteStudents.filter((u: any) => u.division && offeringDivs.includes(String(u.division).trim().toUpperCase()))
        : instituteStudents;
      const students = divisionMatched.length > 0 ? divisionMatched : instituteStudents;

      // Get existing enrollments to avoid duplicates
      const existing = await storage.listEnrollments({ courseOfferingId });
      const existingStudentIds = new Set(existing.map((e: any) => e.studentId));

      let enrolledCount = 0;
      for (const student of students) {
        if (existingStudentIds.has(student.id)) continue;
        await storage.createEnrollment({
          studentId: student.id,
          courseOfferingId,
          enrollmentType: "admin_assigned",
          status: "active",
          enrolledByAdminId: req.user?.userId,
        } as any);
        enrolledCount++;
      }

      // Update student count on the offering
      const updatedEnrollments = await storage.listEnrollments({ courseOfferingId });
      await storage.updateCourseOffering(courseOfferingId, { studentCount: updatedEnrollments.length } as any);

      res.json({ enrolledCount });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/institutes/:id/hierarchy", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const tree = await storage.getHierarchyTree(id);
      if (!tree) return res.status(404).json({ message: "Institute not found" });
      res.json(tree);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/hierarchy", requireAuth, async (_req: Request, res: Response) => {
    try {
      const insts = await storage.listInstitutes();
      if (insts.length === 0) return res.json(null);
      const tree = await storage.getHierarchyTree(insts[0].id);
      res.json(tree);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/institutes/:id/schools", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const school = await storage.createSchool({ ...req.body, instituteId: req.params.id });
      res.status(201).json(school);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/schools/:instituteId", requireAuth, async (req: Request, res: Response) => {
    try {
      res.json(await storage.listSchools(req.params.instituteId as string));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/schools/:id/departments", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const school = await storage.getSchool(id);
      if (!school) return res.status(404).json({ message: "School not found" });
      const dept = await storage.createDepartment({ ...req.body, schoolId: req.params.id, instituteId: school.instituteId });
      res.status(201).json(dept);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/departments/:id/programs", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const dept = await storage.getDepartment(id);
      if (!dept) return res.status(404).json({ message: "Department not found" });
      const prog = await storage.createProgram({ ...req.body, departmentId: req.params.id, schoolId: dept.schoolId, instituteId: dept.instituteId });
      res.status(201).json(prog);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/programs/:id/years", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const yr = await storage.createYear({ ...req.body, programId: req.params.id });
      res.status(201).json(yr);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/years/:id/divisions", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const yr = await storage.getYear(id);
      if (!yr) return res.status(404).json({ message: "Year not found" });
      const div = await storage.createDivision({ ...req.body, yearId: req.params.id, programId: yr.programId });
      res.status(201).json(div);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/institutes/:id/terms", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const term = await storage.createTerm({ ...req.body, instituteId: req.params.id });
      res.status(201).json(term);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── HIERARCHY NODE CRUD (update + retire) ──────────────────────────────────
  // Generic PATCH/DELETE for each entity type
  app.patch("/api/hierarchy/institute/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateInstitute(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "Institute not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/hierarchy/school/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateSchool(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "School not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });
  app.delete("/api/hierarchy/school/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      await storage.deleteSchool(req.params.id as string);
      res.json({ message: "School retired" });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/hierarchy/department/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateDepartment(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "Department not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });
  app.delete("/api/hierarchy/department/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      await storage.deleteDepartment(req.params.id as string);
      res.json({ message: "Department retired" });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/hierarchy/program/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateProgram(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "Program not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });
  app.delete("/api/hierarchy/program/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      await storage.deleteProgram(req.params.id as string);
      res.json({ message: "Program retired" });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/hierarchy/year/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateYear(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "Year not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });
  app.delete("/api/hierarchy/year/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      await storage.deleteYear(req.params.id as string);
      res.json({ message: "Year retired" });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/hierarchy/division/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const result = await storage.updateDivision(req.params.id as string, req.body);
      if (!result) return res.status(404).json({ message: "Division not found" });
      res.json(result);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });
  app.delete("/api/hierarchy/division/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      await storage.deleteDivision(req.params.id as string);
      res.json({ message: "Division retired" });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.get("/api/terms/:instituteId", requireAuth, async (req: Request, res: Response) => {
    try {
      res.json(await storage.listTerms(req.params.instituteId as string));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/courses", requireAuth, requireRole("admin", "teacher"), async (req: Request, res: Response) => {
    try {
      const course = await storage.createCourse(req.body);
      res.status(201).json(course);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/courses", requireAuth, async (req: Request, res: Response) => {
    try {
      const { instituteId, departmentId } = req.query;
      const list = await storage.listCourses({
        instituteId: instituteId as string,
        departmentId: departmentId as string,
      });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/courses/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const course = await storage.getCourse(req.params.id as string);
      if (!course) return res.status(404).json({ message: "Course not found" });
      res.json(course);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/courses/:id", requireAuth, requireRole("admin", "teacher"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const course = await storage.updateCourse(id, req.body);
      if (!course) return res.status(404).json({ message: "Course not found" });
      res.json(course);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/courses/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      await storage.deleteCourse(id);
      res.json({ message: "Course deleted" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/course-offerings", requireAuth, requireRole("admin", "teacher"), async (req: Request, res: Response) => {
    try {
      const offering = await storage.createCourseOffering(req.body);
      res.status(201).json(offering);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/course-offerings", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseId, termId, instituteId } = req.query;
      const list = await storage.listCourseOfferings({
        courseId: courseId as string,
        termId: termId as string,
        instituteId: instituteId as string,
      });

      const enriched = await Promise.all(list.map(enrichCourseOffering));
      res.json(enriched);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/course-offerings/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const co = await storage.getCourseOffering(id);
      if (!co) return res.status(404).json({ message: "Course offering not found" });

      res.json(await enrichCourseOffering(co));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/course-offerings/:id", requireAuth, requireRole("admin", "teacher"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const co = await storage.updateCourseOffering(id, req.body);
      if (!co) return res.status(404).json({ message: "Course offering not found" });
      res.json(co);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/courses/:offeringId/teachers", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { offeringId } = req.params as { offeringId: string };
      const co = await storage.getCourseOffering(offeringId);
      if (!co) return res.status(404).json({ message: "Course offering not found" });
      const { teacherId, sectionNames } = req.body;
      const currentTeachers = [...((co.teachers as any[]) || [])];
      if (!currentTeachers.some((t: any) => t.teacherId === teacherId)) {
        currentTeachers.push({ teacherId, sectionNames: sectionNames || [], assignedAt: new Date().toISOString() });
      }
      const updated = await storage.updateCourseOffering(offeringId, { teachers: currentTeachers });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/admin/courses/:offeringId/teachers/:teacherId", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { offeringId, teacherId } = req.params as { offeringId: string, teacherId: string };
      const co = await storage.getCourseOffering(offeringId);
      if (!co) return res.status(404).json({ message: "Course offering not found" });
      const currentTeachers = ((co.teachers as any[]) || []).filter((t: any) => t.teacherId !== teacherId);
      const updated = await storage.updateCourseOffering(offeringId, { teachers: currentTeachers });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/enrollments", requireAuth, async (req: Request, res: Response) => {
    try {
      const enrollment = await storage.createEnrollment(req.body);
      res.status(201).json(enrollment);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/me/enroll", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId, sectionName } = req.body;
      const co = await storage.getCourseOffering(courseOfferingId);
      if (!co) return res.status(404).json({ message: "Course offering not found" });

      const enrollment = await storage.createEnrollment({
        studentId: req.user!.userId,
        courseOfferingId,
        sectionName,
        enrollmentType: "student_selected",
        status: (co.studentCount || 0) >= (co.capacity || 100) ? "waitlisted" : "active",
      });

      await storage.updateCourseOffering(courseOfferingId, {
        studentCount: (co.studentCount || 0) + 1,
      });

      res.status(enrollment.status === "waitlisted" ? 202 : 200).json(enrollment);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/me/enroll/:enrollmentId", requireAuth, async (req: Request, res: Response) => {
    try {
      const { enrollmentId } = req.params as { enrollmentId: string };
      const enrollment = await storage.getEnrollment(enrollmentId);
      if (!enrollment) return res.status(404).json({ message: "Enrollment not found" });
      if (enrollment.studentId !== req.user!.userId) return res.status(403).json({ message: "Not your enrollment" });
      if (enrollment.enrollmentType !== "student_selected") return res.status(400).json({ message: "Cannot unenroll from admin-assigned courses" });

      await storage.updateEnrollment(enrollmentId, { status: "withdrawn" });
      res.json({ message: "Unenrolled successfully" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/admin/enrollment/:id/promote", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const enrollment = await storage.getEnrollment(id);
      if (!enrollment) return res.status(404).json({ message: "Enrollment not found" });
      const updated = await storage.updateEnrollment(id, { status: "active" });
      const co = await storage.getCourseOffering(enrollment.courseOfferingId);
      if (co && enrollment.status === "waitlisted") {
        await storage.updateCourseOffering(co.id, { studentCount: (co.studentCount || 0) + 1 });
      }
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/admin/enrollment/:id", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      await storage.deleteEnrollment(id);

      await storage.createAuditLog({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        action: "DELETE_ENROLLMENT",
        targetId: id,
        targetType: "enrollment",
        ipAddress: req.ip,
        metadata: { reason: req.body.reason },
      });

      res.json({ message: "Enrollment removed" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/me/courses", requireAuth, async (req: Request, res: Response) => {
    try {
      const myEnrollments = await storage.listEnrollments({ studentId: req.user!.userId });
      const activeEnrollments = myEnrollments.filter(e => e.status === "active");

      const result = await Promise.all(activeEnrollments.map(async (enrollment) => {
        const co = await storage.getCourseOffering(enrollment.courseOfferingId);
        if (!co) return null;
        const course = await storage.getCourse(co.courseId);
        const teacherIds = (co.teachers as any[] || []).map((t: any) => t.teacherId);
        const teacherUsers = await Promise.all(teacherIds.map((tid: string) => storage.getUser(tid)));

        return {
          ...co,
          course: course || { id: co.courseId, code: "", name: "Unknown", description: "", prerequisites: [] },
          teachers: teacherUsers.filter(Boolean).map(sanitizeUser),
          enrollmentId: enrollment.id,
          progress: enrollment.progress || 0,
        };
      }));

      res.json(result.filter(Boolean));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  const ALLOWED_UPLOAD_EXTS = new Set([
    ".pdf", ".docx", ".txt", ".md",
    ".png", ".jpg", ".jpeg", ".webp",
    ".mp3", ".wav", ".m4a", ".ogg", ".mp4", ".webm",
  ]);

  app.post("/api/content", requireAuth, requireRole("teacher", "admin"), upload.single("file"), async (req: Request, res: Response) => {
    try {
      const { title, courseOfferingId, description, contentType, type, tags, sourceLanguage = "en" } = req.body;

      if (!courseOfferingId) {
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(400).json({ message: "courseOfferingId is required to upload content" });
      }

      const resolvedTitle =
        (typeof title === "string" && title.trim()) ||
        req.file?.originalname ||
        "";
      if (!resolvedTitle) {
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(400).json({ message: "A title or uploaded file is required" });
      }

      if (req.file) {
        const ext = path.extname(req.file.originalname || "").toLowerCase();
        if (ext && !ALLOWED_UPLOAD_EXTS.has(ext)) {
          if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
          return res.status(400).json({
            message: `Unsupported file type (${ext}). Upload PDF, DOCX, TXT, image, or audio/video files.`,
          });
        }
      }

      let parsedTags: string[] = [];
      if (Array.isArray(tags)) {
        parsedTags = tags.map(String);
      } else if (typeof tags === "string" && tags.trim()) {
        try {
          const decoded = JSON.parse(tags);
          if (!Array.isArray(decoded)) {
            if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.status(400).json({ message: "tags must be a JSON array of strings" });
          }
          parsedTags = decoded.map(String);
        } catch {
          if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
          return res.status(400).json({ message: "Invalid JSON in tags field" });
        }
      }

      const safeSourceLang: SupportedLanguage =
        (["en", "hi", "mr", "ta", "bn"] as const).includes(sourceLanguage as SupportedLanguage)
          ? (sourceLanguage as SupportedLanguage)
          : "en";

      const contentItem = await storage.createContentItem({
        title: resolvedTitle,
        courseOfferingId,
        description,
        type: type || contentType || "document",
        sourceLanguage: safeSourceLang,
        tags: parsedTags,
        ownerTeacherId: req.user!.userId,
        uploadedBy: req.user!.userId,
        originalFilePath: req.file?.path,
        originalMimeType: req.file?.mimetype,
        originalSizeBytes: req.file?.size,
        originalFilename: req.file?.originalname,
        fileSize: req.file ? `${(req.file.size / (1024 * 1024)).toFixed(1)} MB` : undefined,
        publishStatus: "converting",
        formats: ["original"],
        conversionProgress: { tier1: "in_progress", tier2: "in_progress" },
      });

      // Resolve teacher & course metadata for durable conversion queue visibility
      const [uploader, offering] = await Promise.all([
        storage.getUser(req.user!.userId),
        storage.getCourseOffering(courseOfferingId),
      ]);
      const course = offering ? await storage.getCourse(offering.courseId) : undefined;

      if (req.file) {
        const defaultTargetLang: SupportedLanguage = safeSourceLang === "en" ? "hi" : "en";
        await enqueueContentIngestion({
          contentId: contentItem.id,
          courseOfferingId,
          contentTitle: resolvedTitle,
          courseName: course?.name || "Course",
          teacherName: uploader?.name || "Faculty",
          inputPath: req.file.path,
          targetLanguage: defaultTargetLang,
        });
      } else {
        await storage.updateContentItem(contentItem.id, { publishStatus: "draft" });
      }

      res.status(201).json(contentItem);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/content", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId, publishStatus, uploadedBy } = req.query;
      const effectivePublishStatus =
        req.user!.role === "student" ? "published" : (publishStatus as string);
      const list = await storage.listContentItems({
        courseOfferingId: courseOfferingId as string,
        publishStatus: effectivePublishStatus,
        uploadedBy: uploadedBy as string,
      });
      const isReviewer = req.user!.role === "teacher" || req.user!.role === "admin";
      const allOfferings = await storage.listCourseOfferings();
      const allCourses = await storage.listCourses();
      const courseById = new Map(allCourses.map((c) => [c.id, c]));
      const offeringCourseMap = new Map(
        allOfferings.map((o) => {
          const course = courseById.get(o.courseId);
          return [o.id, course ? `${course.code} ${course.name}` : "Course"];
        })
      );

      const enriched = list.map((item) => {
          const formatStatuses = deriveFormatStatuses(item, { forReviewer: isReviewer });
          const formats = deriveReadyFormats(item, { forReviewer: isReviewer });

          const t1Done = formatStatuses.transcript === "COMPLETED" && formatStatuses.audio === "COMPLETED";
          const t1Active =
            item.publishStatus === "converting" ||
            (!t1Done && (item.transcriptStatus === "PENDING" || item.audioStatus === "PENDING"));
          const t2Review =
            formatStatuses.simplified === "READYFORREVIEW" ||
            item.publishStatus === "review_required";
          const t2Done =
            !t2Review &&
            (formatStatuses.simplified === "COMPLETED" ||
              formatStatuses.braille === "COMPLETED" ||
              item.publishStatus === "published");
          const t2Active =
            !t2Done &&
            !t2Review &&
            (item.publishStatus === "converting" || item.simplifiedStatus === "PENDING");

          const conversionProgress = {
            tier1: t1Done ? "completed" : t1Active ? "in_progress" : "pending",
            tier2: t2Review ? "ready_for_review" : t2Done ? "completed" : t2Active ? "in_progress" : "pending",
          };

          return {
            ...item,
            courseName: offeringCourseMap.get(item.courseOfferingId) || "Course",
            formats,
            formatStatuses,
            conversionProgress,
          };
        });
        res.json(enriched);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/content/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      if (req.user!.role === "student" && item.publishStatus !== "published") {
        return res.status(403).json({ message: "This lesson is awaiting faculty review and approval." });
      }
      const isReviewer = req.user!.role === "teacher" || req.user!.role === "admin";
      res.json({
        ...item,
        formats: deriveReadyFormats(item, { forReviewer: isReviewer }),
        formatStatuses: deriveFormatStatuses(item, { forReviewer: isReviewer }),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── SERVE CONVERTED FORMAT CONTENT ──────────────────────────────────────────
  app.get("/api/content/:id/format/:format", requireAuth, async (req: Request, res: Response) => {
    try {
      const item = await storage.getContentItem(req.params.id as string);
      if (!item) return res.status(404).json({ message: "Content item not found" });

      const formatKey = req.params.format as string;
      const rawLang = typeof req.query.lang === "string" ? req.query.lang.trim().toLowerCase() : "";
      const requestedLang = (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(rawLang)
        ? (rawLang as SupportedLanguage)
        : undefined;
      const isReviewer = req.user!.role === 'teacher' || req.user!.role === 'admin';
      const formats = (item.availableFormats as Record<string, any>) || {};
      let formatData = formats[formatKey];

      if (!formatData && formatKey === "high_contrast") {
        formatData = formats["highContrast"];
      }

      // Fall back to explicit column paths/statuses when availableFormats is missing/stale
      if (!formatData || !formatData.path) {
        const columnFallbackMap: Record<string, { path?: string | null; status?: string | null }> = {
          original: { path: item.originalFilePath, status: "COMPLETED" },
          transcript: { path: item.transcriptPath, status: item.transcriptStatus },
          simplified: { path: item.simplifiedPath, status: item.simplifiedStatus },
          braille: { path: item.braillePath, status: item.brailleStatus },
          high_contrast: { path: item.highContrastPath, status: item.highContrastStatus },
          highContrast: { path: item.highContrastPath, status: item.highContrastStatus },
        };
        const fb = columnFallbackMap[formatKey];
        if (fb?.path) {
          formatData = {
            path: fb.path,
            status: fb.status || "COMPLETED",
          };
        }
      }

      // Helper: self-heal text-based formats dynamically from canonicalGraph / adaptations
      // so Railway/ephemeral containers, seeded rows, and non-English simplified requests never 404.
      const serveSynthesizedTextFormat = async (
        key: string,
        lang?: SupportedLanguage
      ): Promise<boolean> => {
        const lower = key.toLowerCase();
        if (lower !== "transcript" && lower !== "simplified" && lower !== "braille") {
          return false;
        }
        const graph = await ensureCanonicalGraphForContent(item);
        const adaptations = {
          ...((item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {}),
        };

        let targetAdapt: LanguageAdaptation | null = null;
        if (lower === "simplified" && lang && lang !== "en") {
          const existingLang = adaptations[lang];
          if (
            existingLang &&
            (isReviewer ||
              existingLang.status === "APPROVED" ||
              (item.publishStatus === "published" && existingLang.status === "READY_FOR_REVIEW"))
          ) {
            targetAdapt = existingLang;
          } else if (isReviewer || item.publishStatus === "published") {
            const generated = await adaptLessonToLanguage(graph, lang);
            adaptations[lang] = generated;
            const totalCost = Object.values(adaptations).reduce(
              (sum, a) => sum + (a?.estimatedCostUsd || 0),
              0
            );
            await storage.updateContentItem(item.id, {
              canonicalGraph: graph,
              languageAdaptations: adaptations,
              estimatedCostUsd: Number(totalCost.toFixed(4)),
            });
            targetAdapt = generated;
          }
        } else {
          targetAdapt = adaptations["en"] || Object.values(adaptations).find(Boolean) || null;
        }

        let textBody = "";
        if (lower === "simplified" && targetAdapt?.sections?.length) {
          textBody = targetAdapt.sections
            .map((s) => `${s.heading ? `${s.heading}\n` : ""}${s.simplifiedText || s.bilingualText || s.originalText}`)
            .join("\n\n");
        } else if (graph?.extractedPages?.length) {
          textBody = graph.extractedPages
            .map((p) => {
              const body = p.rawText || (p.paragraphs || []).map((para) => para.text).join("\n\n");
              return `${p.heading ? `${p.heading}\n` : ""}${body}`;
            })
            .join("\n\n");
        } else {
          textBody = `${item.title}\n\n${item.description || "Structured lesson content."}`;
        }

        if (lower === "braille") {
          const { generateBraille: genBraille } = await import("./services/conversionService");
          const brf = genBraille(textBody);
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.send(brf);
          return true;
        }

        const langSuffix =
          lower === "simplified" && lang && lang !== "en"
            ? ` — Simplified Notes (${SUPPORTED_LANGUAGES[lang].name})\n\n`
            : lower === "simplified"
              ? " — Simplified Notes\n\n"
              : "\n\n";
        const header = `${item.title}${langSuffix}`;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.send(textBody.startsWith(item.title) ? textBody : `${header}${textBody}`);
        return true;
      };

      // Non-English simplified notes are always served from localized adaptations (never the static English file)
      if (formatKey === "simplified" && requestedLang && requestedLang !== "en") {
        if (!isReviewer && item.publishStatus !== "published") {
          return res.status(403).json({
            message: "This lesson is awaiting faculty review and approval.",
          });
        }
        if (await serveSynthesizedTextFormat("simplified", requestedLang)) return;
      }

      if (!formatData || !formatData.path) {
        if (await serveSynthesizedTextFormat(formatKey, requestedLang)) return;
        return res.status(404).json({ message: `Format '${formatKey}' not available` });
      }

      const allowedStatuses = isReviewer
        ? ['COMPLETED', 'APPROVED', 'READYFORREVIEW']
        : ['COMPLETED', 'APPROVED'];

      if (!allowedStatuses.includes(formatData.status)) {
        return res.status(403).json({
          message: `Format '${formatKey}' is awaiting teacher approval (status: ${formatData.status})`,
        });
      }

      const filePath: string = formatData.path;

      // Determine content type from the file extension
      const ext = filePath.split('.').pop()?.toLowerCase() || '';
      const mimeMap: Record<string, string> = {
        'txt': 'text/plain; charset=utf-8',
        'brf': 'text/plain; charset=utf-8',
        'pdf': 'application/pdf',
        'html': 'text/html; charset=utf-8',
        'mp3': 'audio/mpeg',
        'wav': 'audio/wav',
      };
      const contentType = mimeMap[ext] || 'application/octet-stream';

      // Resolve local disk candidate first (supports both absolute paths and relative uploads/ paths)
      const normalizedSlashes = filePath.replace(/\\/g, '/');
      const localCandidates: string[] = [];
      if (path.isAbsolute(filePath)) {
        localCandidates.push(filePath);
      } else {
        localCandidates.push(path.join(process.cwd(), normalizedSlashes));
        if (normalizedSlashes.startsWith('converted/')) {
          localCandidates.push(path.join(process.cwd(), 'uploads', normalizedSlashes));
        }
      }
      const existingLocalPath = localCandidates.find((p) => fs.existsSync(p));
      if (existingLocalPath) {
        res.setHeader('Content-Type', contentType);
        return res.send(fs.readFileSync(existingLocalPath));
      }

      // Check Azure Blob if configured and path looks like a blob key
      const isAzurePath = !path.isAbsolute(filePath) && !normalizedSlashes.startsWith('uploads/') && !normalizedSlashes.startsWith('.');
      if (isAzurePath) {
        try {
          const { downloadBuffer } = await import('./services/blobStorage');
          const buffer = await downloadBuffer(filePath);
          if (buffer) {
            res.setHeader('Content-Type', contentType);
            return res.send(buffer);
          }
        } catch {
          // Fall through to self-healing synthesis below
        }
      }

      // Self-heal if file is missing on ephemeral disk (e.g. Railway redeploy)
      if (await serveSynthesizedTextFormat(formatKey)) return;
      return res.status(404).json({ message: "File not found on disk" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/content/:id", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.updateContentItem(id, req.body);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      res.json(item);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/content/:id/publish", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const existing = await storage.getContentItem(id);
      if (!existing) return res.status(404).json({ message: "Content item not found" });

      const adaptations = (existing.languageAdaptations as Record<string, LanguageAdaptation> | null) || {};
      const adaptationList = Object.values(adaptations);
      const hasApprovedAdaptation = adaptationList.some((a) => a?.status === "APPROVED");
      const hasPendingAdaptation = adaptationList.some((a) => a?.status === "READY_FOR_REVIEW");
      const simplifiedPending = existing.simplifiedStatus === "READYFORREVIEW";

      if ((simplifiedPending || hasPendingAdaptation) && !hasApprovedAdaptation) {
        return res.status(409).json({
          message: "Review and approve AI-generated adaptations before publishing to students.",
          requiresReview: true,
        });
      }

      const item = await storage.updateContentItem(id, { publishStatus: "published" });
      if (!item) return res.status(404).json({ message: "Content item not found" });
      res.json(item);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/content/:id/soft-delete", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.softDeleteContentItem(id, req.user!.userId);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      res.json(item);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── IMPACT CHECK ──────────────────────────────────────────
  app.get("/api/content/:id/impact", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const impact = await storage.getContentImpact(id);
      res.json(impact);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── RESTORE FROM TRASH ────────────────────────────────────
  app.post("/api/content/:id/restore", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.restoreContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      res.json(item);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── PERMANENT DELETE (admin only) ─────────────────────────
  app.delete("/api/content/:id/permanent", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      await storage.permanentDeleteContentItem(id);
      res.json({ message: "Content permanently deleted" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── KOKORO TTS GENERATION ───────────────────────────────────
  app.post("/api/tts/generate", requireAuth, async (req: Request, res: Response) => {
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    req.on("close", onClose);

    try {
      const { text, voice = "af_bella" } = req.body;
      if (!text) return res.status(400).json({ message: "text is required" });

      // Run Kokoro ONNX inference in a dedicated worker thread so Express never hangs
      const cachePath = await generateKokoroAudioOffThread(
        String(text),
        String(voice),
        controller.signal
      );

      if (controller.signal.aborted || res.writableEnded) return;

      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "public, max-age=86400");
      fs.createReadStream(cachePath).pipe(res);
    } catch (error: any) {
      if (controller.signal.aborted || res.writableEnded) return;
      console.error("[Kokoro] Generation error:", error);
      res.status(500).json({
        message: "TTS generation failed.",
        error: error.message,
      });
    } finally {
      req.off("close", onClose);
    }
  });

  // ── KOKORO VOICES LIST ────────────────────────────────────
  app.get("/api/tts/voices", requireAuth, async (_req: Request, res: Response) => {
    const voices = [
      { id: "af_heart",    name: "Heart",    gender: "F", accent: "American" },
      { id: "af_bella",    name: "Bella",    gender: "F", accent: "American" },
      { id: "af_sarah",    name: "Sarah",    gender: "F", accent: "American" },
      { id: "af_nicole",   name: "Nicole",   gender: "F", accent: "American" },
      { id: "am_michael",  name: "Michael",  gender: "M", accent: "American" },
      { id: "am_fenrir",   name: "Fenrir",   gender: "M", accent: "American" },
      { id: "am_puck",     name: "Puck",     gender: "M", accent: "American" },
      { id: "bf_emma",     name: "Emma",     gender: "F", accent: "British"  },
      { id: "bf_isabella", name: "Isabella", gender: "F", accent: "British"  },
      { id: "bm_george",   name: "George",   gender: "M", accent: "British"  },
      { id: "bm_fable",    name: "Fable",    gender: "M", accent: "British"  },
    ];
    res.json(voices);
  });

  app.get("/api/content/:id/delete-impact", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });

      res.json({
        viewCount: item.viewCount || 0,
        studentsWithProgressRecord: item.progressCount || 0,
        linkedAssessments: (item.linkedAssessments as string[]).map(id => ({ id, title: "Assessment" })),
        activeViewersLast24h: 0,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── SIGNED URL FOR FORMAT CONTENT ───────────────────────────────────────────
  // GET /api/content/:contentId/format-url
  app.get("/api/content/:contentId/format-url", requireAuth, async (req: Request, res: Response) => {
    try {
      const { contentId } = req.params as { contentId: string };
      const { format, redirect: shouldRedirect, lang } = req.query as {
        format: string;
        redirect?: string;
        lang?: string;
      };
      const normalizedLang = typeof lang === "string" ? lang.trim().toLowerCase() : "";
      const isNonEnglishLang =
        normalizedLang !== "" &&
        normalizedLang !== "en" &&
        (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(normalizedLang);

      const item = await storage.getContentItem(contentId);
      if (!item) return res.status(404).json({ error: 'Content item not found' });

      const isReviewer = req.user!.role === 'teacher' || req.user!.role === 'admin';
      if (!isReviewer && format === 'simplified' && item.simplifiedStatus === 'READYFORREVIEW') {
        return res.status(403).json({
          error: 'Simplified version is awaiting teacher approval before student access.',
        });
      }

      // Route non-English simplified notes through the localized format endpoint
      if (format === "simplified" && isNonEnglishLang) {
        const url = `/api/content/${contentId}/format/simplified?lang=${normalizedLang}`;
        if (shouldRedirect === "true") return res.redirect(url);
        return res.json({ url, source: "local" });
      }

      const pathMap: Record<string, string | null> = {
        original: (item as any).originalFilePath ?? null,
        transcript: (item as any).transcriptPath ?? null,
        simplified: (item as any).simplifiedPath ?? null,
        audio: (item as any).audioPath ?? null,
        highContrast: (item as any).highContrastPath ?? null,
        high_contrast: (item as any).highContrastPath ?? null,
        braille: (item as any).braillePath ?? null,
      };

      // Fallback: legacy JSONB lookup
      const formats = (item.availableFormats as Record<string, any>) || {};
      const fallbackPath = formats[format]?.path ?? null;

      const filePath = pathMap[format] ?? fallbackPath ?? null;

      const selfHealable = format === "transcript" || format === "simplified" || format === "braille";

      if (!filePath) {
        if (selfHealable) {
          const url = `/api/content/${contentId}/format/${format}`;
          if (shouldRedirect === "true") return res.redirect(url);
          return res.json({ url, source: "local" });
        }
        return res.status(404).json({
          error: `Format '${format}' is not yet available for this content item.`
        });
      }

      const normalizedSlashes = filePath.replace(/\\/g, "/");
      const isAzurePath = normalizedSlashes.startsWith("converted/");

      // Check local disk first (handles both Windows/POSIX absolute paths and relative paths)
      const relativeLocalPath = normalizedSlashes.startsWith("converted/")
        ? `uploads/${normalizedSlashes}`
        : normalizedSlashes.replace(/^.*uploads\//, "uploads/");
      const absoluteLocalPath = path.isAbsolute(filePath)
        ? filePath
        : path.join(process.cwd(), relativeLocalPath);

      if (fs.existsSync(absoluteLocalPath)) {
        const url = `/api/content/file/${relativeLocalPath}`;
        if (shouldRedirect === "true") return res.redirect(url);
        return res.json({ url, source: "local" });
      }

      if (isAzurePath) {
        const { getBlobUrl } = await import("./services/blobStorage");
        const url = getBlobUrl(filePath);
        if (shouldRedirect === "true") return res.redirect(url);
        return res.json({ url, source: "azure" });
      }

      // If file is missing on disk (e.g. fresh container / Railway), route to self-healing endpoint
      if (selfHealable) {
        const url = `/api/content/${contentId}/format/${format}`;
        if (shouldRedirect === "true") return res.redirect(url);
        return res.json({ url, source: "local" });
      }

      return res.status(404).json({ error: `Format '${format}' file is not available.` });

    } catch (err: any) {
      console.error('[FormatURL] Error:', err.message);
      return res.status(500).json({ error: 'Failed to resolve format URL', detail: err.message });
    }
  });

  app.get("/api/content/trash", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const list = await storage.listContentItems({ publishStatus: "soft_deleted" });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/student/content", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId } = req.query;
      const list = await storage.listContentItems({
        courseOfferingId: courseOfferingId as string,
        publishStatus: "published",
      });
      res.json(
        list.map((item) => ({
          ...item,
          formats: deriveReadyFormats(item, { forReviewer: false }),
          formatStatuses: deriveFormatStatuses(item, { forReviewer: false }),
        }))
      );
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/conversion-jobs", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { contentId, courseOfferingId, status } = req.query;
      const list = await storage.listConversionJobs({
        contentId: contentId as string,
        courseOfferingId: courseOfferingId as string,
        status: status as string,
      });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/conversions/my-queue", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const allJobs = await storage.listConversionJobs();
      const activeStatuses = new Set(["pending", "in_progress", "ready_for_review", "failed"]);
      let list = allJobs.filter((j) => activeStatuses.has(String(j.status)));
      if (req.user!.role === "teacher") {
        const allOfferings = await storage.listCourseOfferings();
        const myOfferingIds = new Set(
          allOfferings
            .filter((co) => ((co.teachers as any[]) || []).some((t: any) => t.teacherId === req.user!.userId))
            .map((co) => co.id)
        );
        list = list.filter((j) => Boolean(j.courseOfferingId) && myOfferingIds.has(j.courseOfferingId!));
      }
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/conversions/:jobId/approve", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { jobId } = req.params as { jobId: string };
      const job = await storage.updateConversionJob(jobId, {
        status: "approved",
        reviewedByTeacherId: req.user!.userId,
        reviewedAt: new Date(),
      });
      if (!job) return res.status(404).json({ message: "Conversion job not found" });

      // Sync parent content item and adaptation status so publication and student views stay consistent
      const parentItem = await storage.getContentItem(job.contentId);
      if (parentItem) {
        const updateFields: Record<string, any> = {};
        if (job.formatType === "simplified") {
          updateFields.simplifiedStatus = "APPROVED";
          if (parentItem.simplifiedPath) {
            await patchAvailableFormats(parentItem.id, "simplified", parentItem.simplifiedPath, "APPROVED");
          }
        }
        if (job.outputPath?.startsWith("adaptation:")) {
          const lang = job.outputPath.replace("adaptation:", "") as SupportedLanguage;
          const adaptations = { ...((parentItem.languageAdaptations as Record<string, LanguageAdaptation>) || {}) };
          if (adaptations[lang]) {
            adaptations[lang] = {
              ...adaptations[lang],
              status: "APPROVED",
              fidelityAudit: {
                ...adaptations[lang].fidelityAudit,
                reviewedByTeacherId: req.user!.userId,
                approvedAt: new Date().toISOString(),
                resolvedCount: adaptations[lang].fidelityAudit.flaggedCount,
                flags: adaptations[lang].fidelityAudit.flags.map((f) =>
                  f.status === "pending" ? { ...f, status: "approved_as_is", resolvedAt: new Date().toISOString() } : f
                ),
              },
              derivedAssets: {
                ...adaptations[lang].derivedAssets,
                audioStatus: "COMPLETED",
                brailleStatus: "COMPLETED",
                offlineBundleReady: true,
                generatedAt: new Date().toISOString(),
              },
            };
            updateFields.languageAdaptations = adaptations;
          }
        }
        updateFields.publishStatus = "published";
        await storage.updateContentItem(parentItem.id, updateFields);
      }

      res.json(job);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/conversions/:jobId/reject", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { jobId } = req.params as { jobId: string };
      const job = await storage.updateConversionJob(jobId, {
        status: "rejected",
        reviewedByTeacherId: req.user!.userId,
        reviewedAt: new Date(),
      });
      if (!job) return res.status(404).json({ message: "Conversion job not found" });

      const parentItem = await storage.getContentItem(job.contentId);
      if (parentItem) {
        const updateFields: Record<string, any> = { publishStatus: "review_required" };
        if (job.formatType === "simplified") {
          updateFields.simplifiedStatus = "FAILED";
        }
        if (job.outputPath?.startsWith("adaptation:")) {
          const lang = job.outputPath.replace("adaptation:", "") as SupportedLanguage;
          const adaptations = { ...((parentItem.languageAdaptations as Record<string, LanguageAdaptation>) || {}) };
          if (adaptations[lang]) {
            adaptations[lang] = {
              ...adaptations[lang],
              status: "FAILED",
              errorMessage: "Rejected during faculty fidelity review.",
            };
            updateFields.languageAdaptations = adaptations;
          }
        }
        await storage.updateContentItem(parentItem.id, updateFields);
      }

      res.json(job);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/conversions/:jobId/retry", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { jobId } = req.params as { jobId: string };
      const updated = await enqueueJobRetry(jobId);
      if (!updated) return res.status(404).json({ message: "Conversion job not found" });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/conversions", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { status } = req.query;
      const list = await storage.listConversionJobs({ status: status as string });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assessments", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const assessment = await storage.createAssessment({
        ...req.body,
        ownerTeacherId: req.user!.userId,
        questionCount: req.body.questions?.length || 0,
      });
      res.status(201).json(assessment);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/assessments", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId } = req.query;
      const list = await storage.listAssessments({
        courseOfferingId: courseOfferingId as string,
      });

      if (req.user!.role === "student") {
        const enriched = await Promise.all(list.map(async (a) => {
          const sub = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, a.id);
          const safeAssessment = stripAssessmentAnswersForStudent(a, sub);
          return {
            ...safeAssessment,
            status: sub ? (sub.status === "graded" ? "graded" : sub.status === "submitted" ? "completed" : sub.status) : "upcoming",
            score: sub?.totalScore,
          };
        }));
        return res.json(enriched);
      }

      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/assessments/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const assessment = await storage.getAssessment(id);
      if (!assessment) return res.status(404).json({ message: "Assessment not found" });

      if (req.user!.role === "student") {
        const sub = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, assessment.id);
        const safeAssessment = stripAssessmentAnswersForStudent(assessment, sub);
        return res.json({
          ...safeAssessment,
          status: sub ? (sub.status === "graded" ? "graded" : sub.status === "submitted" ? "completed" : sub.status) : "upcoming",
          score: sub?.totalScore,
          submission: sub,
        });
      }

      res.json(assessment);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/assessments/:id", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const assessment = await storage.updateAssessment(id, req.body);
      if (!assessment) return res.status(404).json({ message: "Assessment not found" });
      res.json(assessment);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/assessments/:id", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      await storage.deleteAssessment(id);
      res.json({ message: "Assessment deleted" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── CONTENT PROGRESS TRACKING ───────────────────────────────────────────────
  app.post("/api/content/:contentId/progress", requireAuth, async (req: Request, res: Response) => {
    try {
      const { progressPercent } = req.body;
      const { contentId } = req.params as { contentId: string };
      const studentId = req.user!.userId;

      const { contentProgress } = await import("@shared/schema");
      const { db } = await import("./db");
      const { eq, and } = await import("drizzle-orm");

      const safePercent = Math.min(100, Math.max(0, Number(progressPercent) || 0));
      const [existing] = await db
        .select()
        .from(contentProgress)
        .where(
          and(
            eq(contentProgress.studentId, studentId),
            eq(contentProgress.contentId, contentId)
          )
        );

      if (existing) {
        await db
          .update(contentProgress)
          .set({
            progressPercent: safePercent,
            lastViewedAt: new Date(),
            isCompleted: safePercent >= 95,
            updatedAt: new Date(),
          })
          .where(eq(contentProgress.id, existing.id));
      } else {
        await db.insert(contentProgress).values({
          studentId,
          contentId,
          progressPercent: safePercent,
          lastViewedAt: new Date(),
          isCompleted: safePercent >= 95,
          updatedAt: new Date(),
        });
      }

      return res.json({ ok: true });
    } catch (error: any) {
      console.error('[Progress] Error saving progress:', error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/content/:contentId/progress", requireAuth, async (req: Request, res: Response) => {
    try {
      const { contentId } = req.params as { contentId: string };
      const studentId = req.user!.userId;

      const { contentProgress } = await import("@shared/schema");
      const { db } = await import("./db");
      const { eq, and } = await import("drizzle-orm");

      const [progress] = await db.select()
        .from(contentProgress)
        .where(
          and(
            eq(contentProgress.studentId, studentId),
            eq(contentProgress.contentId, contentId)
          )
        );

      return res.json({ progressPercent: progress?.progressPercent || 0 });
    } catch (error: any) {
      console.error('[Progress] Error fetching progress:', error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assessments/:id/start", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const assessment = await storage.getAssessment(id);
      if (!assessment) return res.status(404).json({ message: "Assessment not found" });

      const existing = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, id as string);
      if (existing && existing.status !== "paused") {
        return res.json(existing);
      }

      const user = await storage.getUser(req.user!.userId);
      const multiplier = (user?.preferences as any)?.extendedTimeMultiplier || 1.0;

      if (existing && existing.status === "paused") {
        const updated = await storage.updateSubmission(existing.id, {
          status: "in_progress",
          pausedAt: null,
        });
        return res.json(updated);
      }

      const submission = await storage.createSubmission({
        assessmentId: id,
        studentId: req.user!.userId,
        courseOfferingId: assessment.courseOfferingId,
        status: "in_progress",
        appliedTimeMultiplier: multiplier,
        timeStartedAt: new Date(),
        responses: [],
      });

      res.status(201).json(submission);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/assessments/:id/answer", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const existing = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, id);
      if (!existing) return res.status(404).json({ message: "No active submission found" });

      const { questionId, responseType, textAnswer, filePath } = req.body;
      const responses = (existing.responses as any[]) || [];
      const idx = responses.findIndex((r: any) => r.questionId === questionId);
      const response = { questionId, responseType, textAnswer, filePath };

      if (idx >= 0) responses[idx] = response;
      else responses.push(response);

      const updated = await storage.updateSubmission(existing.id, { responses });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assessments/:id/save-exit", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const existing = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, id);
      if (!existing) return res.status(404).json({ message: "No active submission found" });

      const updated = await storage.updateSubmission(existing.id, {
        status: "paused",
        pausedAt: new Date(),
        remainingSeconds: req.body.remainingSeconds,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assessments/:id/resume", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const existing = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, id);
      if (!existing) return res.status(404).json({ message: "No submission found" });
      if (existing.status !== "paused") return res.status(400).json({ message: "Submission is not paused" });

      const updated = await storage.updateSubmission(existing.id, {
        status: "in_progress",
        pausedAt: null,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assessments/:id/submit", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const existing = await storage.getSubmissionByStudentAndAssessment(req.user!.userId, id);
      if (!existing) return res.status(404).json({ message: "No active submission found" });

      const assessment = await storage.getAssessment(id);
      if (!assessment) return res.status(404).json({ message: "Assessment not found" });

      let totalScore = 0;
      const responses = (existing.responses as any[]) || [];
      const questions = (assessment.questions as any[]) || [];

      responses.forEach((resp: any) => {
        const q = questions.find((q: any) => q.id === resp.questionId);
        if (q && (q.type === "multiple_choice" || q.type === "multi_select") && q.correctAnswers) {
          const selectedIdx = q.options?.findIndex((o: any) => o.id === resp.textAnswer);
          if (q.correctAnswers.includes(selectedIdx)) {
            resp.score = q.marks || 1;
            totalScore += resp.score;
          } else {
            resp.score = 0;
          }
        }
      });

      const updated = await storage.updateSubmission(existing.id, {
        status: "submitted",
        timeSubmittedAt: new Date(),
        responses,
        totalScore,
      });

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  const isThreadParticipant = (thread: any, userId: string): boolean => {
    if (!thread || !Array.isArray(thread.participants)) return false;
    return thread.participants.some((p: any) => (typeof p === "string" ? p === userId : p?.id === userId));
  };

  app.get("/api/messages/contacts", requireAuth, async (req: Request, res: Response) => {
    try {
      const allUsers = await storage.listUsers({ status: "active" });
      const role = req.user!.role;
      const contacts = allUsers
        .filter((u) => {
          if (u.id === req.user!.userId) return false;
          if (role === "student") return u.role === "teacher" || u.role === "admin";
          return true;
        })
        .map((u) => ({
          id: u.id,
          name: u.name,
          role: u.role,
          email: u.email,
        }));
      res.json(contacts);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/threads", requireAuth, async (req: Request, res: Response) => {
    try {
      const creator = await storage.getUser(req.user!.userId);
      if (!creator) return res.status(401).json({ message: "User not found" });

      const recipientIds: string[] = [];
      if (typeof req.body?.recipientId === "string" && req.body.recipientId.trim()) {
        recipientIds.push(req.body.recipientId.trim());
      }
      if (Array.isArray(req.body?.participantIds)) {
        for (const id of req.body.participantIds) {
          if (typeof id === "string" && id.trim()) recipientIds.push(id.trim());
        }
      }

      const uniqueIds = Array.from(new Set(recipientIds.filter((id) => id !== creator.id)));
      if (uniqueIds.length === 0) {
        return res.status(400).json({ message: "At least one recipient is required" });
      }

      const resolvedRecipients = (
        await Promise.all(uniqueIds.map((id) => storage.getUser(id)))
      ).filter((u): u is NonNullable<typeof u> => Boolean(u));

      if (resolvedRecipients.length === 0) {
        return res.status(404).json({ message: "Recipient not found" });
      }

      const participants = [
        { id: creator.id, name: creator.name, role: creator.role },
        ...resolvedRecipients.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      ];

      const initialMessage =
        typeof req.body?.initialMessage === "string" ? req.body.initialMessage.trim() : "";
      const subject =
        typeof req.body?.courseName === "string" && req.body.courseName.trim()
          ? req.body.courseName.trim().slice(0, 120)
          : typeof req.body?.title === "string" && req.body.title.trim()
            ? req.body.title.trim().slice(0, 120)
            : `Direct: ${resolvedRecipients.map((r) => r.name).join(", ")}`;
      const courseOfferingId =
        typeof req.body?.courseOfferingId === "string" && req.body.courseOfferingId.trim()
          ? req.body.courseOfferingId.trim()
          : undefined;

      const participantSetKey = (list: Array<{ id?: string } | string>) =>
        Array.from(
          new Set(
            list
              .map((p) => (typeof p === "string" ? p : p?.id))
              .filter(Boolean)
          )
        )
          .sort()
          .join(",");
      const desiredKey = participantSetKey(participants);

      // Resume existing direct thread with the exact same member set instead of creating duplicates
      if (!courseOfferingId) {
        const existingThreads = await storage.listThreads({ participantId: creator.id });
        const duplicate = existingThreads.find(
          (t: any) =>
            (t.scope === "direct" || !t.courseOfferingId) &&
            Array.isArray(t.participants) &&
            participantSetKey(t.participants) === desiredKey
        );
        if (duplicate) {
          const now = new Date();
          if (initialMessage) {
            await storage.createMessage({
              threadId: duplicate.id,
              senderId: creator.id,
              senderName: creator.name,
              senderRole: creator.role,
              content: initialMessage.slice(0, 5000),
              type: "text",
              read: false,
            });
          }
          const updated = await storage.updateThread(duplicate.id, {
            ...(subject && !duplicate.courseName ? { courseName: subject } : {}),
            ...(initialMessage
              ? {
                  lastMessage: initialMessage.slice(0, 200),
                  lastMessageTime: now,
                  unreadCount: (duplicate.unreadCount || 0) + 1,
                }
              : {}),
          });
          return res.status(200).json({ ...(updated || duplicate), unreadCount: 0, reused: true });
        }
      }

      const now = new Date();
      const thread = await storage.createThread({
        instituteId: creator.instituteId || undefined,
        scope: courseOfferingId ? "course" : "direct",
        courseOfferingId,
        courseName: subject,
        participants,
        lastMessage: initialMessage || "Conversation started",
        lastMessageTime: now,
        unreadCount: initialMessage ? 1 : 0,
      });

      if (initialMessage) {
        await storage.createMessage({
          threadId: thread.id,
          senderId: creator.id,
          senderName: creator.name,
          senderRole: creator.role,
          content: initialMessage.slice(0, 5000),
          type: "text",
          read: false,
        });
      }

      res.status(201).json({ ...thread, unreadCount: 0 });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/threads", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId } = req.query;
      const list = await storage.listThreads({
        courseOfferingId: courseOfferingId as string,
      });
      const userId = req.user!.userId;
      const visible =
        req.user!.role === "admin"
          ? list
          : list.filter((t) => isThreadParticipant(t, userId));

      const unreadByThread = await storage.getUnreadCountsForUser(
        visible.map((t) => t.id),
        userId
      );

      res.json(
        visible.map((t) => ({
          ...t,
          unreadCount: unreadByThread[t.id] ?? 0,
        }))
      );
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/messages/unread-count", requireAuth, async (req: Request, res: Response) => {
    try {
      const userId = req.user!.userId;
      const allThreads = await storage.listThreads({});
      const myThreads = allThreads.filter((t) => isThreadParticipant(t, userId));
      const unreadByThread = await storage.getUnreadCountsForUser(
        myThreads.map((t) => t.id),
        userId
      );
      const count = Object.values(unreadByThread).reduce((sum, n) => sum + n, 0);
      res.json({ count });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/threads/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const thread = await storage.getThread(id);
      if (!thread) return res.status(404).json({ message: "Thread not found" });
      if (req.user!.role !== "admin" && !isThreadParticipant(thread, req.user!.userId)) {
        return res.status(403).json({ message: "You do not have access to this conversation" });
      }
      res.json(thread);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/threads/:id/messages", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const thread = await storage.getThread(id);
      if (!thread) return res.status(404).json({ message: "Thread not found" });
      if (req.user!.role !== "admin" && !isThreadParticipant(thread, req.user!.userId)) {
        return res.status(403).json({ message: "You do not have access to this conversation" });
      }
      const list = await storage.listMessages(id);
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/threads/:id/read", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const thread = await storage.getThread(id);
      if (!thread) return res.status(404).json({ message: "Thread not found" });
      if (req.user!.role !== "admin" && !isThreadParticipant(thread, req.user!.userId)) {
        return res.status(403).json({ message: "You do not have access to this conversation" });
      }
      const markedRead = await storage.markThreadMessagesRead(id, req.user!.userId);
      if (markedRead > 0 || (thread.unreadCount ?? 0) > 0) {
        await storage.updateThread(id, { unreadCount: 0 });
      }
      res.json({ markedRead });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/threads/:id/messages", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const thread = await storage.getThread(id);
      if (!thread) return res.status(404).json({ message: "Thread not found" });
      if (req.user!.role !== "admin" && !isThreadParticipant(thread, req.user!.userId)) {
        return res.status(403).json({ message: "You do not have access to this conversation" });
      }

      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
      if (!content) {
        return res.status(400).json({ message: "Message content is required" });
      }
      if (content.length > 5000) {
        return res.status(400).json({ message: "Message exceeds maximum allowed length" });
      }

      const user = await storage.getUser(req.user!.userId);
      const message = await storage.createMessage({
        threadId: id,
        senderId: req.user!.userId,
        senderName: user?.name || "Unknown",
        senderRole: req.user!.role,
        content,
        type: req.body?.type || "text",
        read: false,
      });

      await storage.updateThread(id, {
        lastMessage: content,
        lastMessageTime: new Date(),
        unreadCount: (thread.unreadCount ?? 0) + 1,
      });

      res.status(201).json(message);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/messages", requireAuth, async (req: Request, res: Response) => {
    try {
      const threadId = typeof req.body?.threadId === "string" ? req.body.threadId.trim() : "";
      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
      if (!threadId || !content) {
        return res.status(400).json({ message: "threadId and content are required" });
      }
      const thread = await storage.getThread(threadId);
      if (!thread) return res.status(404).json({ message: "Thread not found" });
      if (req.user!.role !== "admin" && !isThreadParticipant(thread, req.user!.userId)) {
        return res.status(403).json({ message: "You do not have access to this conversation" });
      }

      const user = await storage.getUser(req.user!.userId);
      const message = await storage.createMessage({
        threadId,
        senderId: req.user!.userId,
        senderName: user?.name || "Unknown",
        senderRole: req.user!.role,
        content: content.slice(0, 5000),
        type: req.body?.type || "text",
        read: false,
      });

      await storage.updateThread(threadId, {
        lastMessage: content,
        lastMessageTime: new Date(),
        unreadCount: (thread.unreadCount ?? 0) + 1,
      });

      res.status(201).json(message);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/announcements", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
      if (!title || !content) {
        return res.status(400).json({ message: "Title and message content are required" });
      }
      if (title.length > 200 || content.length > 5000) {
        return res.status(400).json({ message: "Announcement exceeds maximum allowed length" });
      }

      const user = await storage.getUser(req.user!.userId);
      const isUrgent = Boolean(req.body?.urgent || req.body?.isUrgent);
      const courseOfferingId =
        typeof req.body?.courseOfferingId === "string" && req.body.courseOfferingId.trim()
          ? req.body.courseOfferingId.trim()
          : undefined;
      let courseName =
        typeof req.body?.courseName === "string" && req.body.courseName.trim()
          ? req.body.courseName.trim()
          : undefined;

      if (courseOfferingId && !courseName) {
        const offering = await storage.getCourseOffering(courseOfferingId);
        if (offering) {
          const course = await storage.getCourse(offering.courseId);
          courseName = course?.name;
        }
      }

      const announcement = await storage.createAnnouncement({
        title,
        content,
        courseOfferingId,
        courseName,
        targetScope: courseOfferingId ? "course" : "institute",
        authorId: req.user!.userId,
        instituteId: user?.instituteId || undefined,
        senderName: user?.name || "Unknown",
        senderRole: req.user!.role,
        urgent: isUrgent,
        isUrgent,
        publishedAt: new Date(),
      });
      res.status(201).json(announcement);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/announcements", requireAuth, async (req: Request, res: Response) => {
    try {
      const { courseOfferingId } = req.query;
      const list = await storage.listAnnouncements({
        courseOfferingId: courseOfferingId as string,
      });
      res.json(list);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/announcements/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const announcement = await storage.getAnnouncement(id);
      if (!announcement) return res.status(404).json({ message: "Announcement not found" });
      res.json(announcement);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/announcements/:id", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await storage.getAnnouncement(id);
      if (!existing) return res.status(404).json({ message: "Announcement not found" });
      if (req.user!.role !== "admin" && existing.authorId !== req.user!.userId) {
        return res.status(403).json({ message: "You can only edit your own announcements" });
      }

      const patch: Record<string, any> = {};
      if (typeof req.body?.title === "string") {
        const title = req.body.title.trim();
        if (!title) return res.status(400).json({ message: "Title cannot be empty" });
        patch.title = title;
      }
      if (typeof req.body?.content === "string") {
        const content = req.body.content.trim();
        if (!content) return res.status(400).json({ message: "Message content cannot be empty" });
        patch.content = content;
      }
      if (typeof req.body?.urgent === "boolean" || typeof req.body?.isUrgent === "boolean") {
        const isUrgent = Boolean(req.body.urgent ?? req.body.isUrgent);
        patch.urgent = isUrgent;
        patch.isUrgent = isUrgent;
      }

      const announcement = await storage.updateAnnouncement(id, patch);
      res.json(announcement);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/announcements/:id", requireAuth, requireRole("teacher", "admin"), async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await storage.getAnnouncement(id);
      if (!existing) return res.status(404).json({ message: "Announcement not found" });
      if (req.user!.role !== "admin" && existing.authorId !== req.user!.userId) {
        return res.status(403).json({ message: "You can only delete your own announcements" });
      }
      await storage.deleteAnnouncement(id);
      res.json({ message: "Announcement deleted" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/dashboard/stats", requireAuth, requireRole("admin"), async (_req: Request, res: Response) => {
    try {
      const stats = await storage.getAdminStats();
      res.json(stats);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/dashboard/alerts", requireAuth, requireRole("admin"), async (_req: Request, res: Response) => {
    try {
      const failedJobs = await storage.listConversionJobs({ status: "failed" });
      res.json({
        alerts: failedJobs.map(j => ({
          type: "conversion_failure",
          message: `Conversion failed: ${j.contentTitle} - ${j.formatType}`,
          jobId: j.id,
          errorMessage: j.errorMessage,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/users/:id/workload", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const allOfferings = await storage.listCourseOfferings();
      const teacherOfferings = allOfferings.filter(co =>
        (co.teachers as any[] || []).some((t: any) => t.teacherId === req.params.id)
      );
      const offeringIds = new Set(teacherOfferings.map((co) => co.id));
      const pendingJobs = (await storage.listConversionJobs({ status: "ready_for_review" })).filter(
        (j) => Boolean(j.courseOfferingId) && offeringIds.has(j.courseOfferingId!)
      );

      res.json({
        assignedOfferings: teacherOfferings.length,
        pendingReviews: pendingJobs.length,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/audit-logs", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const { actorId, action } = req.query;
      const logs = await storage.listAuditLogs({
        actorId: actorId as string,
        action: action as string,
      });
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/settings", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const insts = await storage.listInstitutes();
      if (insts.length === 0) return res.json(null);
      const settings = await storage.getPlatformSettings(insts[0].id);
      res.json(settings);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/admin/settings/:section", requireAuth, requireRole("admin"), async (req: Request, res: Response) => {
    try {
      const insts = await storage.listInstitutes();
      if (insts.length === 0) return res.status(404).json({ message: "No institute found" });

      const section = req.params.section as string;
      const allowedSections = new Set(["institution", "branding", "apiKeys", "integrations", "notifications", "security"]);
      if (!allowedSections.has(section)) {
        return res.status(400).json({ message: `Unsupported settings section '${section}'` });
      }

      const updateData: any = {};
      updateData[section] = req.body;

      const settings = await storage.upsertPlatformSettings(insts[0].id, updateData);
      res.json(settings);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/student/dashboard", requireAuth, async (req: Request, res: Response) => {
    try {
      const myEnrollments = await storage.listEnrollments({ studentId: req.user!.userId });
      const activeEnrollments = myEnrollments.filter(e => e.status === "active");
      console.log(`[Dashboard] Student ${req.user!.userId} has ${activeEnrollments.length} active enrollments: ${activeEnrollments.map(e => e.courseOfferingId).join(', ')}`);

      const coursesData = await Promise.all(activeEnrollments.map(async (enrollment) => {
        const co = await storage.getCourseOffering(enrollment.courseOfferingId);
        if (!co) {
          console.warn(`[Dashboard] Course offering ${enrollment.courseOfferingId} not found for enrollment ${enrollment.id}`);
          return null;
        }
        const course = await storage.getCourse(co.courseId);
        return {
          ...co,
          course: course || { id: co.courseId, code: "", name: "Unknown", description: "", prerequisites: [] },
          progress: enrollment.progress || 0,
        };
      }));

      const allContent = [];
      for (const enrollment of activeEnrollments) {
        const items = await storage.listContentItems({
          courseOfferingId: enrollment.courseOfferingId,
          publishStatus: "published",
        });
        console.log(` - Offering ${enrollment.courseOfferingId}: found ${items.length} published items`);
        allContent.push(...items);
      }

      const allAssessments = [];
      for (const enrollment of activeEnrollments) {
        const items = await storage.listAssessments({
          courseOfferingId: enrollment.courseOfferingId,
        });
        allAssessments.push(...items);
      }

      const recentAnnouncements = await storage.listAnnouncements();

      // Sort all content by date descending before slicing
      allContent.sort((a: any, b: any) => 
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );

      console.log(`[Dashboard] Found ${allContent.length} items for student ${req.user!.userId}. Returning top 5.`);
      allContent.slice(0, 5).forEach(c => console.log(` - ${c.title} (${c.courseOfferingId})`));

      res.json({
        courses: coursesData.filter(Boolean),
        recentContent: allContent.slice(0, 5).map((item) => ({
          ...item,
          formats: deriveReadyFormats(item, { forReviewer: false }),
          formatStatuses: deriveFormatStatuses(item, { forReviewer: false }),
        })),
        upcomingAssessments: allAssessments.slice(0, 5),
        announcements: recentAnnouncements.slice(0, 5),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/teacher/dashboard", requireAuth, async (req: Request, res: Response) => {
    try {
      const allOfferings = await storage.listCourseOfferings();
      const myOfferings = allOfferings.filter(co =>
        (co.teachers as any[] || []).some((t: any) => t.teacherId === req.user!.userId)
      );

      const coursesData = await Promise.all(myOfferings.map(async (co) => {
        const course = await storage.getCourse(co.courseId);
        const content = await storage.listContentItems({ courseOfferingId: co.id });
        return {
          ...co,
          course: course || { id: co.courseId, code: "", name: "Unknown", description: "", prerequisites: [] },
          contentCount: content.length,
          publishedCount: content.filter(c => c.publishStatus === "published").length,
        };
      }));

      const myOfferingIds = new Set(myOfferings.map((co) => co.id));
      const allPendingReviews = await storage.listConversionJobs({ status: "ready_for_review" });
      const pendingReviews = allPendingReviews.filter(
        (j) => Boolean(j.courseOfferingId) && myOfferingIds.has(j.courseOfferingId!)
      );

      res.json({
        courses: coursesData,
        pendingReviews: pendingReviews.length,
        conversionQueue: pendingReviews.slice(0, 10),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/analytics/events", requireAuth, async (req: Request, res: Response) => {
    try {
      const event = await storage.createAnalyticsEvent({
        userId: req.user!.userId,
        ...req.body,
      });
      res.status(201).json(event);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/admin/analytics", requireAuth, requireRole("admin"), async (_req: Request, res: Response) => {
    try {
      const stats = await storage.getAdminStats();
      res.json(stats);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── BRAILLE BACKFILL (one-time admin utility) ──────────────
  app.post("/api/admin/backfill-braille", requireAuth, 
    async (req: Request, res: Response) => {
    try {
      // Only allow teacher/admin roles
      const user = (req as any).user;
      if (user?.role !== 'teacher' && user?.role !== 'admin') {
        return res.status(403).json({ message: 'Forbidden' });
      }

      // Get all content items that have a transcript but no braille
      const allItems = await storage.listContentItems();
      const candidates = allItems.filter((item: any) =>
        item.transcriptPath &&
        item.transcriptStatus === 'COMPLETED' &&
        (!item.braillePath || item.brailleStatus === 'PENDING' 
          || item.brailleStatus === 'FAILED')
      );

      res.json({
        message: `Starting braille backfill for ${candidates.length} items...`,
        total: candidates.length,
      });

      // Process in background — don't block the response
      (async () => {
        const { generateBraille: genBraille } = await import('./services/conversionService');
        let success = 0;
        let failed = 0;

        for (const item of candidates) {
          try {
            // Read the transcript file to get raw text
            const rawTranscriptPath = (item as any).transcriptPath;
            // Normalize: paths stored as "converted/xxx/..." need "uploads/" prefix
            const transcriptRelPath = rawTranscriptPath.startsWith('converted/')
              ? `uploads/${rawTranscriptPath}`
              : rawTranscriptPath.replace(/^.*uploads[\\/]/, 'uploads/');
            const transcriptAbsPath = path.join(
              process.cwd(), transcriptRelPath
            );

            if (!fs.existsSync(transcriptAbsPath)) {
              console.warn(
                `[Backfill] Transcript missing for ${item.id}`
              );
              failed++;
              continue;
            }

            const rawText = fs.readFileSync(transcriptAbsPath, 'utf-8');
            const brailleText = genBraille(rawText);
            const brailleBuffer = Buffer.from(brailleText, 'utf-8');

            // Save braille file next to transcript
            const brailleDir = path.dirname(transcriptAbsPath);
            const brailleLocalPath = path.join(brailleDir, 'braille.brf');
            fs.writeFileSync(brailleLocalPath, brailleBuffer);
            // Match the path format of the transcript (may or may not include uploads/ prefix)
            const braillePath = rawTranscriptPath.replace(/transcript\.txt$/, 'braille.brf');
            await storage.updateContentItem(item.id, {
              braillePath,
              brailleStatus: 'COMPLETED',
            });
            await patchAvailableFormats(
              item.id, 'braille', braillePath, 'COMPLETED'
            );

            console.log(
              `[Backfill] ✅ Braille done: ${item.id} (${item.title})`
            );
            success++;

          } catch (e) {
            console.error(
              `[Backfill] ❌ Failed for ${item.id}:`, e
            );
            await storage.updateContentItem(item.id, {
              brailleStatus: 'FAILED'
            });
            failed++;
          }
        }

        console.log(
          `[Backfill] Complete — ✅ ${success} done, ❌ ${failed} failed`
        );
      })();

    } catch (error: any) {
      console.error('[Backfill] Route error:', error);
      res.status(500).json({ message: error.message });
    }
  });

  // ─── GHCI 27 MODULAR LESSON GRAPH, ADAPTATION, REVIEW & EXAM COACH API ──────

  async function ensureCanonicalGraphForContent(item: any): Promise<CanonicalLessonGraph> {
    if (item.canonicalGraph) {
      return item.canonicalGraph as CanonicalLessonGraph;
    }

    const { extractDocumentPages } = await import("./services/conversionService");
    let graph: CanonicalLessonGraph | null = null;

    // 1. Try reading from local transcript if available
    if (item.transcriptPath) {
      const rel = String(item.transcriptPath).startsWith("converted/")
        ? `uploads/${item.transcriptPath}`
        : String(item.transcriptPath).replace(/^.*uploads[\\/]/, "uploads/");
      const abs = path.join(process.cwd(), rel);
      if (fs.existsSync(abs)) {
        const raw = fs.readFileSync(abs, "utf-8").replace(/^TRANSCRIPT[\s\S]*?─+\n\n/, "").trim();
        if (raw.length > 40) {
          const pages = raw
            .split(/\n*--- Page Break ---\n*/)
            .map((text, idx) => ({ pageNumber: idx + 1, text: text.trim() }))
            .filter((p) => p.text.length > 0);
          graph = await extractCanonicalLesson({
            title: item.title,
            pages,
            extractionMethod: "plain_text",
            sourceLanguage: (item.sourceLanguage as SupportedLanguage) || "en",
          });
        }
      }
    }

    // 2. Try reading original file from local disk if present
    if (!graph && item.originalFilePath && fs.existsSync(item.originalFilePath)) {
      const buf = fs.readFileSync(item.originalFilePath);
      const extracted = await extractDocumentPages(
        buf,
        item.originalMimeType || "application/pdf",
        item.originalFilename || `${item.title}.pdf`
      );
      if (extracted.rawText.length > 40) {
        graph = await extractCanonicalLesson({
          title: item.title,
          pages: extracted.pages,
          extractionMethod: extracted.extractionMethod,
          sourceLanguage: (item.sourceLanguage as SupportedLanguage) || "en",
        });
      }
    }

    // 3. Fallback: only use Physiology sample for physiology/medical lessons; never inject MBBS content into CS/other courses
    if (!graph) {
      const lowerTitle = String(item.title || "").toLowerCase();
      if (/physio|cardiac|heart|mbbs|respirat|anatomy|renal|neuro/.test(lowerTitle)) {
        graph = buildSamplePhysiologyGraph(item.title);
      } else {
        const fallbackBody =
          item.description && String(item.description).trim().length > 20
            ? String(item.description).trim()
            : `Lecture notes for ${item.title}. Upload a PDF, DOCX, image, or audio file to extract full page-linked sections, diagram walkthroughs, and exam terminology.`;
        graph = {
          version: 1,
          sourceLanguage: (item.sourceLanguage as SupportedLanguage) || "en",
          subjectDomain: "Higher Education Coursework",
          extractionMethod: "plain_text",
          extractedAt: new Date().toISOString(),
          pageCount: 1,
          wordCount: fallbackBody.split(/\s+/).filter(Boolean).length,
          extractedPages: [
            {
              pageNumber: 1,
              heading: item.title,
              rawText: fallbackBody,
              paragraphs: [{ id: "p1-1", text: fallbackBody }],
              diagrams: [],
            },
          ],
          captions: [],
          lockedTerms: [],
        };
      }
    }

    await storage.updateContentItem(item.id, { canonicalGraph: graph });
    return graph;
  }

  app.get("/api/ai/router-config", requireAuth, (_req: Request, res: Response) => {
    res.json({
      router: getAIRouterConfig(),
      languages: SUPPORTED_LANGUAGES,
      presets: ACCESSIBILITY_PRESETS,
    });
  });

  app.get("/api/content/:id/lesson-graph", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      if (req.user!.role === "student" && item.publishStatus !== "published") {
        return res.status(403).json({ message: "This lesson is awaiting faculty review and approval." });
      }

      const graph = await ensureCanonicalGraphForContent(item);
      const allAdaptations = (item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {};
      const isReviewer = req.user!.role === "teacher" || req.user!.role === "admin";

      // Students see approved adaptations plus any on-demand translations on already-published lessons
      const visibleAdaptations: Record<string, LanguageAdaptation> = {};
      for (const [lang, adapt] of Object.entries(allAdaptations)) {
        if (!adapt) continue;
        if (
          isReviewer ||
          adapt.status === "APPROVED" ||
          (item.publishStatus === "published" && adapt.status === "READY_FOR_REVIEW")
        ) {
          visibleAdaptations[lang] = adapt;
        }
      }

      res.json({
        contentId: item.id,
        title: item.title,
        courseOfferingId: item.courseOfferingId,
        sourceLanguage: item.sourceLanguage || graph.sourceLanguage || "en",
        publishStatus: item.publishStatus,
        estimatedCostUsd: item.estimatedCostUsd || 0,
        reviewDurationSec: item.reviewDurationSec || null,
        canonicalGraph: graph,
        languageAdaptations: visibleAdaptations,
        pendingLanguages: isReviewer
          ? Object.values(allAdaptations)
              .filter((a) => a?.status === "READY_FOR_REVIEW")
              .map((a) => a.language)
          : [],
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/content/:id/adapt", requireAuth, async (req: Request, res: Response) => {
    try {
      const parsed = adaptRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid adaptation request", errors: parsed.error.flatten() });
      }

      const { id } = req.params as { id: string };
      const { targetLanguage, forceRegenerate } = parsed.data;
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });

      const existingAdaptations = {
        ...((item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {}),
      };

      if (existingAdaptations[targetLanguage] && !forceRegenerate) {
        const existing = existingAdaptations[targetLanguage];
        const isReviewer = req.user!.role === "teacher" || req.user!.role === "admin";
        if (
          isReviewer ||
          existing.status === "APPROVED" ||
          (item.publishStatus === "published" && existing.status === "READY_FOR_REVIEW")
        ) {
          return res.json({ adaptation: existing, cached: true });
        }
      }

      // Students may trigger on-demand translations only on already-published lessons (unpublished drafts stay locked)
      if (req.user!.role === "student" && item.publishStatus !== "published") {
        return res.status(403).json({
          message: "This lesson has not been published by your professor yet.",
        });
      }

      const graph = await ensureCanonicalGraphForContent(item);
      const adaptation = await adaptLessonToLanguage(graph, targetLanguage);
      existingAdaptations[targetLanguage] = adaptation;

      const totalCost = Object.values(existingAdaptations).reduce(
        (sum, a) => sum + (a?.estimatedCostUsd || 0),
        0
      );

      await storage.updateContentItem(id, {
        canonicalGraph: graph,
        languageAdaptations: existingAdaptations,
        estimatedCostUsd: Number(totalCost.toFixed(4)),
      });

      // Keep teacher review queue in sync
      const existingJobs = await storage.listConversionJobs({ contentId: id });
      const matchingJob = existingJobs.find((j) => j.outputPath === `adaptation:${targetLanguage}`);
      if (matchingJob) {
        await storage.updateConversionJob(matchingJob.id, {
          status: "ready_for_review",
          errorMessage: null,
        });
      } else {
        const offering = await storage.getCourseOffering(item.courseOfferingId);
        const course = offering ? await storage.getCourse(offering.courseId) : undefined;
        const uploader = await storage.getUser(req.user!.userId);
        await storage.createConversionJob({
          contentId: id,
          courseOfferingId: item.courseOfferingId,
          contentTitle: `${item.title} (${SUPPORTED_LANGUAGES[targetLanguage].name})`,
          courseName: course?.name || "Course",
          teacherName: uploader?.name || "Faculty",
          formatType: "simplified",
          tier: 2,
          status: "ready_for_review",
          inputPath: item.originalFilePath || null,
          outputPath: `adaptation:${targetLanguage}`,
        });
      }

      res.status(201).json({ adaptation, cached: false });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post(
    "/api/content/:id/adaptations/:lang/review",
    requireAuth,
    requireRole("teacher", "admin"),
    async (req: Request, res: Response) => {
      try {
        const parsed = reviewAdaptationSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ message: "Invalid review payload", errors: parsed.error.flatten() });
        }

        const { id, lang } = req.params as { id: string; lang: SupportedLanguage };
        const item = await storage.getContentItem(id);
        if (!item) return res.status(404).json({ message: "Content item not found" });

        const adaptations = {
          ...((item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {}),
        };
        const current = adaptations[lang];
        if (!current) {
          return res.status(404).json({ message: `No '${lang}' adaptation exists for this lesson.` });
        }

        const { action, flagId, flagStatus, editedText, sectionEdits, reviewDurationSec } = parsed.data;
        const nowIso = new Date().toISOString();

        // Apply any direct section text edits
        let updatedSections = [...current.sections];
        if (sectionEdits && sectionEdits.length > 0) {
          const editMap = new Map(sectionEdits.map((e) => [e.sectionId, e]));
          updatedSections = updatedSections.map((sec) => {
            const edit = editMap.get(sec.id);
            if (!edit) return sec;
            return {
              ...sec,
              ...(edit.bilingualText !== undefined ? { bilingualText: edit.bilingualText } : {}),
              ...(edit.simplifiedText !== undefined ? { simplifiedText: edit.simplifiedText } : {}),
            };
          });
        }

        let updatedFlags = [...current.fidelityAudit.flags];
        let nextStatus = current.status;
        let derivedAssets = { ...current.derivedAssets };
        let publishStatusUpdate: string | undefined;
        let simplifiedStatusUpdate: string | undefined;

        if (action === "resolve_flag") {
          if (!flagId || !flagStatus) {
            return res.status(400).json({ message: "flagId and flagStatus are required for resolve_flag." });
          }
          updatedFlags = updatedFlags.map((flag) => {
            if (flag.id !== flagId) return flag;
            return {
              ...flag,
              status: flagStatus,
              editedText: editedText ?? flag.editedText,
              resolvedAt: nowIso,
            };
          });
          if (editedText) {
            const targetFlag = updatedFlags.find((f) => f.id === flagId);
            if (targetFlag) {
              updatedSections = updatedSections.map((sec) =>
                sec.id === targetFlag.sectionId ? { ...sec, bilingualText: editedText } : sec
              );
            }
          }
        } else if (action === "reject_all") {
          nextStatus = "FAILED";
          updatedFlags = updatedFlags.map((f) =>
            f.status === "pending" ? { ...f, status: "rejected", resolvedAt: nowIso } : f
          );
          publishStatusUpdate = "review_required";
        } else if (action === "approve_all") {
          nextStatus = "APPROVED";
          updatedFlags = updatedFlags.map((f) =>
            f.status === "pending" ? { ...f, status: "approved_as_is", resolvedAt: nowIso } : f
          );

          // Synthesize downstream derived assets (Braille BRF + Audio Script) strictly on approved text
          const { generateBrailleExport, generateAudioFile } = await import("./services/conversionService");
          const approvedCombinedText = updatedSections
            .map((s) => `${s.heading ? s.heading + "\n" : ""}${s.originalText}\n\n${s.bilingualText}`)
            .join("\n\n");

          const convertedDir = path.join(process.cwd(), "uploads", "converted", id);
          if (!fs.existsSync(convertedDir)) fs.mkdirSync(convertedDir, { recursive: true });

          const brailleResult = generateBrailleExport(approvedCombinedText);
          const brailleFilename = `braille-${lang}.brf`;
          fs.writeFileSync(path.join(convertedDir, brailleFilename), brailleResult.asciiBrf, "utf-8");

          const audioResult = await generateAudioFile(approvedCombinedText, `${item.title}-${lang}`);
          const audioFilename = `audio-${lang}.${audioResult.extension}`;
          fs.writeFileSync(path.join(convertedDir, audioFilename), audioResult.buffer);

          derivedAssets = {
            ...derivedAssets,
            braillePath: `uploads/converted/${id}/${brailleFilename}`,
            brailleStatus: "COMPLETED",
            brailleGrade: "grade_1_ascii_brf",
            audioPath: `uploads/converted/${id}/${audioFilename}`,
            audioStatus: "COMPLETED",
            offlineBundleReady: true,
            generatedAt: nowIso,
          };

          publishStatusUpdate = "published";
          simplifiedStatusUpdate = "APPROVED";
        }

        const resolvedCount = updatedFlags.filter((f) => f.status !== "pending").length;
        const updatedAdaptation: LanguageAdaptation = {
          ...current,
          status: nextStatus,
          sections: updatedSections,
          fidelityAudit: {
            ...current.fidelityAudit,
            flags: updatedFlags,
            resolvedCount,
            reviewedByTeacherId: req.user!.userId,
            reviewDurationSec: reviewDurationSec ?? current.fidelityAudit.reviewDurationSec,
            approvedAt: action === "approve_all" ? nowIso : current.fidelityAudit.approvedAt,
          },
          derivedAssets,
        };

        adaptations[lang] = updatedAdaptation;

        const updatePayload: Record<string, any> = {
          languageAdaptations: adaptations,
          ...(reviewDurationSec !== undefined ? { reviewDurationSec } : {}),
          ...(publishStatusUpdate ? { publishStatus: publishStatusUpdate } : {}),
          ...(simplifiedStatusUpdate ? { simplifiedStatus: simplifiedStatusUpdate } : {}),
        };
        updatePayload.formats = deriveReadyFormats({ ...item, ...updatePayload }, { forReviewer: false });

        const updatedItem = await storage.updateContentItem(id, updatePayload);

        // Sync matching conversionJob row(s) — covers both initial ingest:<lang> and on-demand adaptation:<lang>
        const jobs = await storage.listConversionJobs({ contentId: id });
        const matchingJobs = jobs.filter(
          (j) =>
            j.outputPath === `adaptation:${lang}` ||
            j.outputPath === `ingest:${lang}` ||
            (action === "approve_all" && j.status === "ready_for_review")
        );
        if (matchingJobs.length > 0 && (action === "approve_all" || action === "reject_all")) {
          await Promise.all(
            matchingJobs.map((job) =>
              storage.updateConversionJob(job.id, {
                status: action === "approve_all" ? "approved" : "rejected",
                reviewedByTeacherId: req.user!.userId,
                reviewedAt: new Date(),
              })
            )
          );
        }

        await storage.createAuditLog({
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          action: `ADAPTATION_REVIEW_${action.toUpperCase()}`,
          targetId: id,
          targetType: "content_item",
          ipAddress: req.ip,
          metadata: { language: lang, resolvedCount, flaggedCount: updatedFlags.length, reviewDurationSec },
        });

        res.json({
          adaptation: updatedAdaptation,
          publishStatus: updatedItem?.publishStatus,
        });
      } catch (error: any) {
        res.status(500).json({ message: error.message });
      }
    }
  );

  app.get("/api/content/:id/offline-bundle", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const lang = ((req.query.lang as SupportedLanguage) || "hi") as SupportedLanguage;
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });

      const graph = await ensureCanonicalGraphForContent(item);
      const adaptations = (item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {};
      const adaptation = adaptations[lang] || Object.values(adaptations).find((a) => a?.status === "APPROVED");

      const isReviewer = req.user!.role === "teacher" || req.user!.role === "admin";
      if (!isReviewer && item.publishStatus !== "published") {
        return res.status(403).json({ message: "This lesson is awaiting faculty review and approval." });
      }
      if (adaptation && !isReviewer && adaptation.status !== "APPROVED") {
        return res.status(403).json({ message: "Offline bundle is only available for professor-approved adaptations." });
      }

      const { generateBrailleExport } = await import("./services/conversionService");
      const sections = adaptation
        ? adaptation.sections
        : graph.extractedPages.map((p) => ({
            id: `sec-p${p.pageNumber}`,
            pageNumber: p.pageNumber,
            heading: p.heading,
            originalText: p.rawText,
            bilingualText: p.rawText,
            simplifiedText: p.rawText,
            inlineTerms: [],
            diagramNarrations: p.diagrams.map((d) => ({
              diagramId: d.id,
              pageNumber: d.pageNumber,
              title: d.title,
              spokenDescription: d.spatialAudioScript,
              stepsLocalized: d.steps,
            })),
          }));

      const plainForBraille = sections
        .map((s) => `${s.heading ? s.heading + "\n" : ""}${s.originalText}`)
        .join("\n\n");
      const braille = generateBrailleExport(plainForBraille);
      const practiceQuestions = generateExamCoachQuestions(graph, adaptation?.language || lang);

      const bundle: OfflineStudyBundle = {
        bundleVersion: 1,
        contentId: item.id,
        title: item.title,
        courseOfferingId: item.courseOfferingId,
        language: adaptation?.language || lang,
        exportedAt: new Date().toISOString(),
        approvedAt: adaptation?.fidelityAudit?.approvedAt,
        approximateSizeKb: 0,
        sections,
        lockedTerms: graph.lockedTerms,
        captions: graph.captions,
        brailleAsciiBrf: braille.asciiBrf,
        brailleUnicodePreview: braille.unicodePreview,
        practiceQuestions,
      };

      const sizeBytes = Buffer.byteLength(JSON.stringify(bundle), "utf-8");
      bundle.approximateSizeKb = Math.max(1, Math.ceil(sizeBytes / 1024));

      res.json(bundle);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/content/:id/exam-coach/questions", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const lang = ((req.query.lang as SupportedLanguage) || "hi") as SupportedLanguage;
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      if (req.user!.role === "student" && item.publishStatus !== "published") {
        return res.status(403).json({ message: "This lesson is awaiting faculty review and approval." });
      }

      const graph = await ensureCanonicalGraphForContent(item);
      const questions = generateExamCoachQuestions(graph, lang);
      res.json({ contentId: id, language: lang, questions });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/content/:id/exam-coach/evaluate", requireAuth, async (req: Request, res: Response) => {
    try {
      const parsed = examCoachEvaluateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid exam coach submission", errors: parsed.error.flatten() });
      }

      const { id } = req.params as { id: string };
      const { questionId, studentLanguage, studentAnswer, inputMode, durationSec } = parsed.data;
      const item = await storage.getContentItem(id);
      if (!item) return res.status(404).json({ message: "Content item not found" });
      if (req.user!.role === "student" && item.publishStatus !== "published") {
        return res.status(403).json({ message: "This lesson is awaiting faculty review and approval." });
      }

      const graph = await ensureCanonicalGraphForContent(item);
      const questions = generateExamCoachQuestions(graph, studentLanguage);
      const question = questions.find((q) => q.id === questionId) || questions[0];
      if (!question) {
        return res.status(404).json({ message: "No practice question available for this lesson." });
      }

      const feedback = await evaluateExamCoachAnswer({
        graph,
        question,
        studentLanguage,
        studentAnswer,
      });

      const attempt = await storage.createExamCoachAttempt({
        contentId: id,
        courseOfferingId: item.courseOfferingId,
        studentId: req.user!.userId,
        questionId: question.id,
        studentLanguage,
        inputMode,
        studentAnswer,
        conceptualScore: feedback.conceptualScore,
        englishReadinessScore: feedback.englishReadinessScore,
        durationSec: durationSec ?? null,
        feedback,
      });

      res.status(201).json({ attempt, feedback });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/content/:id/exam-coach/attempts", requireAuth, async (req: Request, res: Response) => {
    try {
      const { id } = req.params as { id: string };
      const isStudent = req.user!.role === "student";
      const attempts = await storage.listExamCoachAttempts({
        contentId: id,
        ...(isStudent ? { studentId: req.user!.userId } : {}),
      });
      res.json(attempts);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/tts/indic", requireAuth, async (req: Request, res: Response) => {
    try {
      const { text, language = "hi", pace = 1.0 } = req.body || {};
      if (!text || typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ message: "text is required" });
      }
      const lang: SupportedLanguage = (language in SUPPORTED_LANGUAGES
        ? language
        : "hi") as SupportedLanguage;
      const result = await synthesizeIndicAudio({
        text,
        language: lang,
        pace: Number(pace) || 1.0,
      });
      if (!result) {
        return res.json({
          fallback: "browser_speech",
          locale: SUPPORTED_LANGUAGES[lang].speechLocale,
          message: "No server-side Indic TTS provider configured; use browser speech synthesis.",
        });
      }
      res.setHeader("Content-Type", result.mimeType);
      res.setHeader("X-TTS-Provider", result.provider);
      res.setHeader("Cache-Control", "private, max-age=3600");
      return res.send(result.buffer);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Indic TTS failed" });
    }
  });

  app.get("/api/pilot/metrics", requireAuth, requireRole("teacher", "admin"), async (_req: Request, res: Response) => {
    try {
      const summary = await storage.getPilotMetricsSummary();
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  return httpServer;
}

