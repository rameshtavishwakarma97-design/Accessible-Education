import fs from "fs";
import path from "path";
import { storage } from "../storage";
import {
  extractDocumentPages,
  generateSimplifiedText,
  generateTranscript,
  generateHighContrastPdf,
  generateAudioFile,
  generateBraille,
} from "./conversionService";
import { isAzureConfigured, uploadBuffer as azureUploadBuffer } from "./blobStorage";
import {
  extractCanonicalLesson,
  ingestMediaToCanonicalGraph,
  adaptLessonToLanguage,
  buildSamplePhysiologyGraph,
  getAIRouterConfig,
} from "./aiRouter";
import {
  SUPPORTED_LANGUAGES,
  deriveReadyFormats,
  type CanonicalLessonGraph,
  type LanguageAdaptation,
  type SupportedLanguage,
} from "@shared/lessonContract";
import type { ConversionJob } from "@shared/schema";

const MAX_CONCURRENT_JOBS = 2;
const POLL_INTERVAL_MS = 4000;
const MAX_RETRIES = 3;

let workerStarted = false;
const activeJobIds = new Set<string>();

async function patchAvailableFormats(
  contentId: string,
  formatKey: string,
  filePath: string,
  status: string
) {
  const item = await storage.getContentItem(contentId);
  if (!item) return;
  const existing = (item.availableFormats as Record<string, any>) || {};
  await storage.updateContentItem(contentId, {
    availableFormats: {
      ...existing,
      [formatKey]: { path: filePath, status },
    },
  });
}

async function saveConvertedFile(
  contentId: string,
  filename: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const convertedDir = path.join(process.cwd(), "uploads", "converted", contentId);
  if (!fs.existsSync(convertedDir)) {
    fs.mkdirSync(convertedDir, { recursive: true });
  }
  const localPath = path.join(convertedDir, filename);
  fs.writeFileSync(localPath, buffer);

  if (isAzureConfigured()) {
    const blobPath = `converted/${contentId}/${filename}`;
    await azureUploadBuffer(blobPath, buffer, mimeType);
    return blobPath;
  }
  return `uploads/converted/${contentId}/${filename}`;
}

function parseTargetLanguage(outputPath?: string | null, fallback: SupportedLanguage = "hi"): SupportedLanguage {
  if (!outputPath) return fallback;
  const parts = outputPath.split(":");
  const lang = parts[1] as SupportedLanguage;
  return lang && lang in SUPPORTED_LANGUAGES ? lang : fallback;
}

async function processIngestionJob(job: ConversionJob): Promise<void> {
  const item = await storage.getContentItem(job.contentId);
  if (!item) {
    throw new Error(`Content item ${job.contentId} no longer exists.`);
  }

  const filePath = job.inputPath || item.originalFilePath;
  const mimeType = item.originalMimeType || "application/pdf";
  const filename = item.originalFilename || `${item.title}.pdf`;
  const sourceLang = ((item.sourceLanguage as SupportedLanguage) || "en");
  const targetLang = parseTargetLanguage(job.outputPath, sourceLang === "en" ? "hi" : "en");

  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Uploaded file missing on disk (${filePath || "none"}).`);
  }

  const fileBuffer = fs.readFileSync(filePath);
  const lowerName = filename.toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isDocOrText =
    isPdf ||
    mimeType.includes("wordprocessingml") ||
    lowerName.endsWith(".docx") ||
    mimeType === "text/plain" ||
    lowerName.endsWith(".txt") ||
    lowerName.endsWith(".md");
  const isImage =
    mimeType.startsWith("image/") ||
    /\.(png|jpe?g|webp)$/i.test(lowerName);
  const isAudioOrVideo =
    mimeType.startsWith("audio/") ||
    mimeType.startsWith("video/") ||
    /\.(mp3|wav|m4a|ogg|mp4|webm)$/i.test(lowerName);

  const cfg = getAIRouterConfig();
  let graph: CanonicalLessonGraph | null = null;
  let rawText = "";

  // 1. Extract Canonical Lesson Graph (text parser first, multimodal vision/STT for scanned PDFs, images, or audio/video)
  if (isAudioOrVideo || isImage) {
    graph = await ingestMediaToCanonicalGraph({
      fileBuffer,
      mimeType: isImage && !mimeType.startsWith("image/") ? "image/png" : mimeType,
      filename,
      title: item.title,
      sourceLanguage: sourceLang,
    });
    rawText = graph.extractedPages.map((p) => p.rawText).join("\n\n");
  } else if (isDocOrText) {
    const extracted = await extractDocumentPages(fileBuffer, mimeType, filename);
    rawText = extracted.rawText;

    // If a PDF is a scanned image (too little selectable text), route straight to multimodal vision OCR!
    if (isPdf && rawText.trim().length < 50) {
      if (cfg.liveMode && cfg.ingestionProvider === "gemini") {
        console.log(`[Worker] PDF "${filename}" appears scanned (${rawText.length} chars); routing to Gemini multimodal vision.`);
        graph = await ingestMediaToCanonicalGraph({
          fileBuffer,
          mimeType: "application/pdf",
          filename,
          title: item.title,
          sourceLanguage: sourceLang,
        });
        rawText = graph.extractedPages.map((p) => p.rawText).join("\n\n");
      } else {
        throw new Error(
          extracted.error ||
            "PDF contains no selectable text (scanned image PDF). Enable live Gemini multimodal vision to parse scanned pages."
        );
      }
    } else if (rawText.trim().length >= 50) {
      graph = await extractCanonicalLesson({
        title: item.title,
        pages: extracted.pages,
        extractionMethod: extracted.extractionMethod,
        sourceLanguage: sourceLang,
      });
    } else {
      throw new Error(extracted.error || "Document contains insufficient readable text.");
    }
  } else {
    throw new Error(`Unsupported file type: ${mimeType}`);
  }

  if (!graph || rawText.trim().length < 20) {
    throw new Error("Could not extract readable lesson content from the uploaded file.");
  }

  // 2. Bilingual Adaptation + Independent Fidelity Audit
  const adaptation = await adaptLessonToLanguage(graph, targetLang);
  const existingAdaptations = {
    ...((item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {}),
    [targetLang]: adaptation,
  };
  const totalCost = Object.values(existingAdaptations).reduce(
    (sum, a) => sum + (a?.estimatedCostUsd || 0),
    0
  );

  await storage.updateContentItem(item.id, {
    canonicalGraph: graph,
    languageAdaptations: existingAdaptations,
    estimatedCostUsd: Number(totalCost.toFixed(4)),
    conversionError: null,
  });

  // 3. Base accessible artifacts (Transcript, Simplified, Braille BRF, Accessible PDF copy, Audio script)
  try {
    const transcriptText = generateTranscript(rawText, filename);
    const transcriptPath = await saveConvertedFile(
      item.id,
      "transcript.txt",
      Buffer.from(transcriptText, "utf-8"),
      "text/plain"
    );
    await storage.updateContentItem(item.id, {
      transcriptPath,
      transcriptStatus: "COMPLETED",
    });
    await patchAvailableFormats(item.id, "transcript", transcriptPath, "COMPLETED");
  } catch (err: any) {
    console.error(`[Worker] Transcript failed for ${item.id}:`, err?.message);
    await storage.updateContentItem(item.id, { transcriptStatus: "FAILED" });
  }

  try {
    // Use grounded simplified sections from the adaptation when available, else run chunked simplification
    const simplifiedFromAdaptation = adaptation.sections
      .map((s) => `## ${s.heading || `Page ${s.pageNumber}`}\n\n${s.simplifiedText}`)
      .join("\n\n---\n\n");
    const simplifiedText =
      simplifiedFromAdaptation.trim().length > 40
        ? simplifiedFromAdaptation
        : await generateSimplifiedText(rawText);

    const simplifiedPath = await saveConvertedFile(
      item.id,
      "simplified.txt",
      Buffer.from(simplifiedText, "utf-8"),
      "text/plain"
    );
    await storage.updateContentItem(item.id, {
      simplifiedPath,
      simplifiedStatus: "READYFORREVIEW",
    });
    await patchAvailableFormats(item.id, "simplified", simplifiedPath, "READYFORREVIEW");
  } catch (err: any) {
    console.error(`[Worker] Simplified text failed for ${item.id}:`, err?.message);
    await storage.updateContentItem(item.id, {
      simplifiedStatus: "FAILED",
      conversionError: `Simplified generation failed: ${err?.message || String(err)}`,
    });
    await patchAvailableFormats(item.id, "simplified", "", "FAILED");
  }

  try {
    const brailleText = generateBraille(rawText);
    const braillePath = await saveConvertedFile(
      item.id,
      "braille.brf",
      Buffer.from(brailleText, "utf-8"),
      "text/plain"
    );
    await storage.updateContentItem(item.id, {
      braillePath,
      brailleStatus: "COMPLETED",
    });
    await patchAvailableFormats(item.id, "braille", braillePath, "COMPLETED");
  } catch (err: any) {
    console.error(`[Worker] Braille failed for ${item.id}:`, err?.message);
    await storage.updateContentItem(item.id, { brailleStatus: "FAILED" });
  }

  if (isPdf) {
    try {
      const hcBuffer = await generateHighContrastPdf(fileBuffer);
      if (hcBuffer) {
        const highContrastPath = await saveConvertedFile(
          item.id,
          "high-contrast.pdf",
          hcBuffer,
          "application/pdf"
        );
        await storage.updateContentItem(item.id, {
          highContrastPath,
          highContrastStatus: "COMPLETED",
        });
        await patchAvailableFormats(item.id, "highContrast", highContrastPath, "COMPLETED");
      } else {
        await storage.updateContentItem(item.id, { highContrastStatus: "FAILED" });
      }
    } catch {
      await storage.updateContentItem(item.id, { highContrastStatus: "FAILED" });
    }
  }

  try {
    const audioResult = await generateAudioFile(rawText, filename);
    const audioPath = await saveConvertedFile(
      item.id,
      `audio.${audioResult.extension}`,
      audioResult.buffer,
      audioResult.mimeType
    );
    await storage.updateContentItem(item.id, {
      audioPath,
      audioStatus: "COMPLETED",
    });
    await patchAvailableFormats(item.id, "audio", audioPath, "COMPLETED");
  } catch (err: any) {
    console.error(`[Worker] Audio script failed for ${item.id}:`, err?.message);
    await storage.updateContentItem(item.id, { audioStatus: "FAILED" });
  }

  // 4. Gate publication behind faculty review and sync derived formats array
  const refreshedItem = await storage.getContentItem(item.id);
  const syncedFormats = deriveReadyFormats(refreshedItem || item, { forReviewer: true });
  await storage.updateContentItem(item.id, {
    publishStatus: "review_required",
    formats: syncedFormats,
  });
  await storage.updateConversionJob(job.id, {
    status: "ready_for_review",
    outputPath: `adaptation:${targetLang}`,
    errorMessage: null,
  });
}

async function processAdaptationJob(job: ConversionJob): Promise<void> {
  const item = await storage.getContentItem(job.contentId);
  if (!item) throw new Error(`Content item ${job.contentId} not found.`);

  const targetLang = parseTargetLanguage(job.outputPath, "hi");
  const graph =
    (item.canonicalGraph as CanonicalLessonGraph | null) ||
    buildSamplePhysiologyGraph(item.title);

  const adaptation = await adaptLessonToLanguage(graph, targetLang);
  const nextAdaptations = {
    ...((item.languageAdaptations as Record<string, LanguageAdaptation> | null) || {}),
    [targetLang]: adaptation,
  };
  const totalCost = Object.values(nextAdaptations).reduce(
    (sum, a) => sum + (a?.estimatedCostUsd || 0),
    0
  );

  await storage.updateContentItem(item.id, {
    canonicalGraph: graph,
    languageAdaptations: nextAdaptations,
    estimatedCostUsd: Number(totalCost.toFixed(4)),
    publishStatus: "review_required",
    conversionError: null,
  });

  await storage.updateConversionJob(job.id, {
    status: "ready_for_review",
    outputPath: `adaptation:${targetLang}`,
    errorMessage: null,
  });
}

async function runSingleJob(job: ConversionJob): Promise<void> {
  if (activeJobIds.has(job.id)) return;
  activeJobIds.add(job.id);

  try {
    await storage.updateConversionJob(job.id, { status: "in_progress", errorMessage: null });

    if (job.outputPath?.startsWith("ingest:")) {
      await processIngestionJob(job);
    } else {
      await processAdaptationJob(job);
    }

    console.log(`[Worker] Completed job ${job.id} (${job.contentTitle}) -> ready_for_review`);
  } catch (err: any) {
    const message = err?.message || String(err);
    console.error(`[Worker] Job ${job.id} failed:`, message);

    const retries = (job.retryCount || 0) + 1;
    if (retries < MAX_RETRIES) {
      await storage.updateConversionJob(job.id, {
        status: "pending",
        retryCount: retries,
        errorMessage: `Retry ${retries}/${MAX_RETRIES}: ${message}`,
      });
    } else {
      await storage.updateConversionJob(job.id, {
        status: "failed",
        retryCount: retries,
        errorMessage: message,
      });
      if (job.outputPath?.startsWith("ingest:")) {
        await storage.updateContentItem(job.contentId, {
          publishStatus: "failed",
          transcriptStatus: "FAILED",
          simplifiedStatus: "FAILED",
          audioStatus: "FAILED",
          brailleStatus: "FAILED",
          conversionError: message,
        });
      }
    }
  } finally {
    activeJobIds.delete(job.id);
    // Immediately check if more pending jobs are waiting
    setImmediate(() => {
      drainPendingJobs().catch(() => {});
    });
  }
}

async function drainPendingJobs(): Promise<void> {
  if (activeJobIds.size >= MAX_CONCURRENT_JOBS) return;
  try {
    const pendingJobs = await storage.listConversionJobs({ status: "pending" });
    // Process oldest pending jobs first (listConversionJobs sorts desc by updatedAt)
    const ordered = [...pendingJobs].reverse();

    for (const job of ordered) {
      if (activeJobIds.size >= MAX_CONCURRENT_JOBS) break;
      if (activeJobIds.has(job.id)) continue;
      void runSingleJob(job);
    }
  } catch (err: any) {
    console.error("[Worker] Poll error:", err?.message || err);
  }
}

export async function enqueueContentIngestion(params: {
  contentId: string;
  courseOfferingId: string;
  contentTitle: string;
  courseName: string;
  teacherName: string;
  inputPath: string;
  targetLanguage: SupportedLanguage;
}): Promise<ConversionJob> {
  const job = await storage.createConversionJob({
    contentId: params.contentId,
    courseOfferingId: params.courseOfferingId,
    contentTitle: params.contentTitle,
    courseName: params.courseName,
    teacherName: params.teacherName,
    formatType: "simplified",
    tier: 1,
    status: "pending",
    inputPath: params.inputPath,
    outputPath: `ingest:${params.targetLanguage}`,
    retryCount: 0,
  });

  setImmediate(() => {
    drainPendingJobs().catch(() => {});
  });
  return job;
}

export async function enqueueJobRetry(jobId: string): Promise<ConversionJob | undefined> {
  const existing = await storage.getConversionJob(jobId);
  if (!existing) return undefined;
  const updated = await storage.updateConversionJob(jobId, {
    status: "pending",
    retryCount: 0,
    errorMessage: null,
  });
  setImmediate(() => {
    drainPendingJobs().catch(() => {});
  });
  return updated;
}

export async function startConversionWorker(): Promise<void> {
  if (workerStarted) return;
  workerStarted = true;

  // Recover jobs that were interrupted mid-flight before a restart
  try {
    const stale = await storage.listConversionJobs({ status: "in_progress" });
    for (const job of stale) {
      const nextStatus = (job.retryCount || 0) < MAX_RETRIES ? "pending" : "failed";
      await storage.updateConversionJob(job.id, {
        status: nextStatus,
        errorMessage:
          nextStatus === "pending"
            ? "Recovered after server restart; re-queued automatically."
            : "Exceeded retry limit after restart.",
      });
    }
    if (stale.length > 0) {
      console.log(`[Worker] Recovered ${stale.length} interrupted conversion job(s).`);
    }
  } catch (err: any) {
    console.warn("[Worker] Startup recovery skipped:", err?.message || err);
  }

  void drainPendingJobs();
  setInterval(() => {
    void drainPendingJobs();
  }, POLL_INTERVAL_MS);

  console.log(
    `[Worker] Durable DB conversion worker started (concurrency=${MAX_CONCURRENT_JOBS}, liveMode=${getAIRouterConfig().liveMode}).`
  );
}
