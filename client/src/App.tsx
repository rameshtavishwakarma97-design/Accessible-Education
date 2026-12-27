import { lazy, Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { AccessibilityProvider } from "@/lib/accessibility-context";
import { AppSidebar } from "@/components/app-sidebar";
import { ProfileSetupModal } from "@/components/profile-setup-modal";
import VoiceCommandEngine from "@/components/voice-command-engine";
import { ErrorBoundary } from "@/components/error-boundary";
import { Skeleton } from "@/components/ui/skeleton";

import LandingPage from "@/pages/landing";
import LoginPage from "@/pages/login";
import NotFound from "@/pages/not-found";

const PreLoginAccessibilityPage = lazy(() => import("@/pages/pre-login-accessibility"));
const StudentDashboard = lazy(() => import("@/pages/student-dashboard"));
const StudentCourses = lazy(() => import("@/pages/student-courses"));
const StudentCourseDetail = lazy(() => import("@/pages/student-course-detail"));
const StudentAssessments = lazy(() => import("@/pages/student-assessments"));
const ContentViewer = lazy(() => import("@/pages/content-viewer"));
const AssessmentTaking = lazy(() => import("@/pages/assessment-taking"));
const MessagesPage = lazy(() => import("@/pages/messages"));
const AnnouncementsPage = lazy(() => import("@/pages/announcements"));
const TeacherDashboard = lazy(() => import("@/pages/teacher-dashboard"));
const TeacherCourses = lazy(() => import("@/pages/teacher-courses"));
const TeacherCourseDetail = lazy(() => import("@/pages/teacher-course-detail"));
const TeacherConversions = lazy(() => import("@/pages/teacher-conversions"));
const TeacherContentLibrary = lazy(() => import("@/pages/teacher-content-library"));
const AdminDashboard = lazy(() => import("@/pages/admin-dashboard"));
const AdminHierarchy = lazy(() => import("@/pages/admin-hierarchy"));
const AdminUsers = lazy(() => import("@/pages/admin-users"));
const AdminCourses = lazy(() => import("@/pages/admin-courses"));
const AdminEnrollment = lazy(() => import("@/pages/admin-enrollment"));
const AdminConversions = lazy(() => import("@/pages/admin-conversions"));
const AdminAnalytics = lazy(() => import("@/pages/admin-analytics"));
const AdminSettings = lazy(() => import("@/pages/admin-settings"));
const ProfilePage = lazy(() => import("@/pages/profile"));

function PageFallback() {
  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
        <Skeleton className="h-32 rounded-lg" />
        <Skeleton className="h-32 rounded-lg" />
        <Skeleton className="h-32 rounded-lg" />
      </div>
      <Skeleton className="h-64 rounded-lg mt-2" />
    </div>
  );
}

/**
 * RoleGuard — while auth is hydrating (token being validated), shows a
 * Skeleton loader instead of redirecting. Once hydrated, checks the user's
 * role and either renders children or redirects to /login.
 */
function RoleGuard({ allowedRoles, children }: { allowedRoles: string[]; children: ReactNode }) {
  const { user, isHydrated } = useAuth();

  if (!isHydrated) {
    return <PageFallback />;
  }

  if (!user) {
    return <Redirect to="/login" />;
  }

  if (!allowedRoles.includes(user.role)) {
    const roleHome =
      user.role === "admin"
        ? "/admin/dashboard"
        : user.role === "teacher"
          ? "/teacher/dashboard"
          : "/student/dashboard";
    return <Redirect to={roleHome} />;
  }

  return <>{children}</>;
}

function AppRoutes() {
  const [location] = useLocation();
  const isLanding = location === "/";
  const isPublic = isLanding || location === "/login" || location === "/pre-login-accessibility";

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-landing", isLanding);
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((el) => {
      if (!(el instanceof HTMLLinkElement || el instanceof HTMLStyleElement)) return;
      if (el.hasAttribute("data-kit-style")) {
        el.disabled = !isLanding;
        return;
      }
      if (el instanceof HTMLLinkElement && el.href.includes("fonts.googleapis.com")) {
        el.disabled = false;
        return;
      }
      el.disabled = isLanding;
    });
    if (!isLanding) {
      document.documentElement.classList.remove("m-enter", "m-enter-done", "mo-js", "mo-safe");
    }
  }, [isLanding]);

  if (isPublic) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Switch>
          <Route path="/" component={LandingPage} />
          <Route path="/login" component={LoginPage} />
          <Route path="/pre-login-accessibility" component={PreLoginAccessibilityPage} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    );
  }

  return (
    <SidebarProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-md"
        data-testid="link-skip-to-content"
      >
        Skip to main content
      </a>
      <div className="flex h-screen w-full" data-testid="app-layout">
        <AppSidebar />
        <div className="flex-1 flex flex-col overflow-hidden">
          <Suspense fallback={<PageFallback />}>
            <Switch>
            {/* ─── Student routes ─── */}
            <Route path="/student/dashboard" component={() => <RoleGuard allowedRoles={["student"]}><StudentDashboard /></RoleGuard>} />
            <Route path="/student/courses" component={() => <RoleGuard allowedRoles={["student"]}><StudentCourses /></RoleGuard>} />
            <Route path="/student/courses/:id" component={() => <RoleGuard allowedRoles={["student"]}><StudentCourseDetail /></RoleGuard>} />
            <Route path="/student/assessments" component={() => <RoleGuard allowedRoles={["student"]}><StudentAssessments /></RoleGuard>} />
            <Route path="/student/assessments/:id" component={() => <RoleGuard allowedRoles={["student"]}><AssessmentTaking /></RoleGuard>} />
            <Route path="/student/content/:id" component={() => <RoleGuard allowedRoles={["student", "teacher", "admin"]}><ContentViewer /></RoleGuard>} />

            {/* ─── Shared routes (any logged-in user) ─── */}
            <Route path="/messages" component={() => <RoleGuard allowedRoles={["student", "teacher", "admin"]}><MessagesPage /></RoleGuard>} />
            <Route path="/announcements" component={() => <RoleGuard allowedRoles={["student", "teacher", "admin"]}><AnnouncementsPage /></RoleGuard>} />

            {/* ─── Teacher routes ─── */}
            <Route path="/teacher/dashboard" component={() => <RoleGuard allowedRoles={["teacher"]}><TeacherDashboard /></RoleGuard>} />
            <Route path="/teacher/courses/:id" component={() => <RoleGuard allowedRoles={["teacher"]}><TeacherCourseDetail /></RoleGuard>} />
            <Route path="/teacher/courses" component={() => <RoleGuard allowedRoles={["teacher"]}><TeacherCourses /></RoleGuard>} />
            <Route path="/teacher/content" component={() => <RoleGuard allowedRoles={["teacher"]}><TeacherContentLibrary /></RoleGuard>} />
            <Route path="/teacher/conversions" component={() => <RoleGuard allowedRoles={["teacher"]}><TeacherConversions /></RoleGuard>} />

            {/* ─── Admin routes ─── */}
            <Route path="/admin/dashboard" component={() => <RoleGuard allowedRoles={["admin"]}><AdminDashboard /></RoleGuard>} />
            <Route path="/admin/hierarchy" component={() => <RoleGuard allowedRoles={["admin"]}><AdminHierarchy /></RoleGuard>} />
            <Route path="/admin/users" component={() => <RoleGuard allowedRoles={["admin"]}><AdminUsers /></RoleGuard>} />
            <Route path="/admin/courses" component={() => <RoleGuard allowedRoles={["admin"]}><AdminCourses /></RoleGuard>} />
            <Route path="/admin/enrollment" component={() => <RoleGuard allowedRoles={["admin"]}><AdminEnrollment /></RoleGuard>} />
            <Route path="/admin/conversions" component={() => <RoleGuard allowedRoles={["admin"]}><AdminConversions /></RoleGuard>} />
            <Route path="/admin/analytics" component={() => <RoleGuard allowedRoles={["admin"]}><AdminAnalytics /></RoleGuard>} />
            <Route path="/admin/settings" component={() => <RoleGuard allowedRoles={["admin"]}><AdminSettings /></RoleGuard>} />

            {/* ─── Profile (any logged-in user) ─── */}
            <Route
              path="/profile"
              component={() => (
                <RoleGuard allowedRoles={["student", "teacher", "admin"]}>
                  <ProfilePage />
                </RoleGuard>
              )}
            />

            <Route component={NotFound} />
            </Switch>
          </Suspense>
        </div>
      </div>
      <ProfileSetupModal />
      <VoiceGlobalMount />
    </SidebarProvider>
  );
}

function VoiceGlobalMount() {
  const { user, setShowProfileSetup } = useAuth();
  const voiceEnabled = (user as any)?.preferences?.voiceEnabled ?? false;
  return (
    <div className="fixed bottom-4 right-4 z-50">
      <VoiceCommandEngine
        defaultEnabled={voiceEnabled}
        onOpenProfile={() => setShowProfileSetup(true)}
      />
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <AccessibilityProvider>
            <Toaster />
            <AppRoutes />
            </AccessibilityProvider>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
