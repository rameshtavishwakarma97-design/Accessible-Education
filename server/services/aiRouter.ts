import {
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
  type CanonicalLessonGraph,
  type LanguageAdaptation,
  type AdaptedLessonSection,
  type FidelityFlag,
  type ExamCoachQuestion,
  type ExamCoachFeedback,
  type LessonPage,
  type LockedTerm,
  type LessonCaptionCue,
} from "@shared/lessonContract";
import type { ExtractedPageText } from "./conversionService";

// ─── PROVIDER ROUTING CONFIGURATION ───────────────────────────────────────────

type AIProviderName =
  | "stub"
  | "gemini"
  | "sarvam"
  | "bhashini"
  | "openai_compatible";

export interface AIRouterConfig {
  liveMode: boolean;
  ingestionProvider: AIProviderName;
  adaptationProvider: AIProviderName;
  fidelityProvider: AIProviderName;
  coachProvider: AIProviderName;
  ttsProvider: AIProviderName;
  sttProvider: AIProviderName;
  geminiModel: string;
  openWeightModel?: string;
  configuredProviders: {
    gemini: boolean;
    sarvam: boolean;
    bhashini: boolean;
    openaiCompatible: boolean;
  };
}

const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-flash-lite-latest";

export function getAIRouterConfig(): AIRouterConfig {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasSarvam = Boolean(process.env.SARVAM_API_KEY);
  const hasBhashini = Boolean(process.env.BHASHINI_USER_ID && process.env.BHASHINI_API_KEY);
  const hasOpenWeight = Boolean(
    process.env.OPEN_WEIGHT_API_URL && process.env.OPEN_WEIGHT_API_KEY
  );

  // Live mode is ON by default whenever at least one LLM key is set,
  // unless explicitly disabled via AI_LIVE_MODE=false (useful for zero-cost offline tests).
  const hasAnyLlm = hasGemini || hasOpenWeight || hasSarvam;
  const liveMode = process.env.AI_LIVE_MODE !== "false" && hasAnyLlm;

  const defaultLlm: AIProviderName = !liveMode
    ? "stub"
    : hasGemini
      ? "gemini"
      : hasOpenWeight
        ? "openai_compatible"
        : "sarvam";

  const defaultTts: AIProviderName = hasSarvam
    ? "sarvam"
    : hasBhashini
      ? "bhashini"
      : "stub";

  return {
    liveMode,
    ingestionProvider:
      (process.env.AI_INGESTION_PROVIDER as AIProviderName) ||
      (liveMode && hasGemini ? "gemini" : "stub"),
    adaptationProvider:
      (process.env.AI_ADAPTATION_PROVIDER as AIProviderName) ||
      (liveMode && hasSarvam && !process.env.AI_ADAPTATION_PROVIDER ? "gemini" : defaultLlm),
    fidelityProvider:
      (process.env.AI_FIDELITY_PROVIDER as AIProviderName) || defaultLlm,
    coachProvider:
      (process.env.AI_COACH_PROVIDER as AIProviderName) || defaultLlm,
    ttsProvider: (process.env.AI_TTS_PROVIDER as AIProviderName) || defaultTts,
    sttProvider:
      (process.env.AI_STT_PROVIDER as AIProviderName) ||
      (liveMode && hasGemini ? "gemini" : "stub"),
    geminiModel: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    openWeightModel: process.env.OPEN_WEIGHT_MODEL || undefined,
    configuredProviders: {
      gemini: hasGemini,
      sarvam: hasSarvam,
      bhashini: hasBhashini,
      openaiCompatible: hasOpenWeight,
    },
  };
}

function safeParseJson<T>(raw: string): T {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Attempt to extract the first top-level JSON object or array
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error("Model response did not contain valid JSON.");
  }
}

// ─── LOW-LEVEL PROVIDER CALLERS ───────────────────────────────────────────────

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

async function callGemini(
  parts: GeminiPart[],
  opts?: { jsonMode?: boolean; timeoutMs?: number; modelOverride?: string }
): Promise<{ text: string; modelUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");

  const primaryModel = opts?.modelOverride || getAIRouterConfig().geminiModel;
  const candidates = Array.from(new Set([primaryModel, FALLBACK_GEMINI_MODEL]));
  let lastError: Error | null = null;

  for (const modelName of candidates) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const body: Record<string, any> = {
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.2,
          ...(opts?.jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      };

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(opts?.timeoutMs ?? 45000),
        body: JSON.stringify(body),
      });

      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`Gemini (${modelName}) error: ${msg}`);
      }

      const textParts: string[] = (data?.candidates?.[0]?.content?.parts || [])
        .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
        .filter(Boolean);
      const text = textParts.join("\n").trim();
      if (!text) {
        throw new Error(`Gemini (${modelName}) returned an empty candidate.`);
      }
      return { text, modelUsed: modelName };
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.warn(`[AIRouter] Model ${modelName} failed: ${lastError.message}`);
    }
  }

  throw lastError || new Error("All Gemini model attempts failed.");
}

async function callOpenAICompatible(
  systemPrompt: string,
  userPrompt: string,
  opts?: { jsonMode?: boolean; timeoutMs?: number }
): Promise<{ text: string; modelUsed: string }> {
  const baseUrl = (process.env.OPEN_WEIGHT_API_URL || "").replace(/\/$/, "");
  const apiKey = process.env.OPEN_WEIGHT_API_KEY || "";
  const model = process.env.OPEN_WEIGHT_MODEL || "llama-3.3-70b-versatile";
  if (!baseUrl || !apiKey) {
    throw new Error("OPEN_WEIGHT_API_URL and OPEN_WEIGHT_API_KEY must be set.");
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 45000),
    body: JSON.stringify({
      model,
      temperature: 0.2,
      ...(opts?.jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Open-weight endpoint (${model}) error: ${data?.error?.message || res.status}`
    );
  }

  const text = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error(`Open-weight endpoint (${model}) returned empty content.`);
  return { text, modelUsed: model };
}

async function callSarvamChat(
  systemPrompt: string,
  userPrompt: string,
  opts?: { timeoutMs?: number }
): Promise<{ text: string; modelUsed: string }> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new Error("SARVAM_API_KEY is not configured.");
  const model = process.env.SARVAM_CHAT_MODEL || "sarvam-m";

  const res = await fetch("https://api.sarvam.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
    },
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 45000),
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Sarvam (${model}) error: ${data?.error?.message || res.status}`);
  }
  const text = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("Sarvam returned empty output.");
  return { text, modelUsed: model };
}

async function callBhashiniTranslate(
  sourceText: string,
  sourceLang: SupportedLanguage,
  targetLang: SupportedLanguage
): Promise<string> {
  const userId = process.env.BHASHINI_USER_ID;
  const apiKey = process.env.BHASHINI_API_KEY;
  const inferenceUrl =
    process.env.BHASHINI_INFERENCE_URL ||
    "https://dhruva-api.bhashini.gov.in/services/inference/pipeline";

  if (!userId || !apiKey) {
    throw new Error("BHASHINI_USER_ID and BHASHINI_API_KEY must be set.");
  }

  const res = await fetch(inferenceUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      userID: userId,
      ulcaApiKey: apiKey,
    },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      pipelineTasks: [
        {
          taskType: "translation",
          config: {
            language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
          },
        },
      ],
      inputData: {
        input: [{ source: sourceText }],
      },
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Bhashini NMT error: HTTP ${res.status}`);
  }
  const translated = data?.pipelineResponse?.[0]?.output?.[0]?.target;
  if (!translated) throw new Error("Bhashini returned no translated text.");
  return String(translated);
}

async function callStructuredTextLLM(
  provider: AIProviderName,
  systemPrompt: string,
  userPrompt: string
): Promise<{ text: string; providerLabel: string }> {
  if (provider === "openai_compatible") {
    const out = await callOpenAICompatible(systemPrompt, userPrompt, { jsonMode: true });
    return { text: out.text, providerLabel: `open-weight:${out.modelUsed}` };
  }
  if (provider === "sarvam") {
    const out = await callSarvamChat(systemPrompt, userPrompt);
    return { text: out.text, providerLabel: `sarvam:${out.modelUsed}` };
  }
  const out = await callGemini([{ text: `${systemPrompt}\n\n${userPrompt}` }], {
    jsonMode: true,
  });
  return { text: out.text, providerLabel: `gemini:${out.modelUsed}` };
}

// ─── INDIC TTS ROUTER (SARVAM BULBUL / BHASHINI / FALLBACK) ──────────────────

export async function synthesizeIndicAudio(params: {
  text: string;
  language: SupportedLanguage;
  pace?: number;
}): Promise<{ buffer: Buffer; mimeType: string; provider: string } | null> {
  const cfg = getAIRouterConfig();
  const cleanText = params.text.replace(/\*\*/g, "").trim().slice(0, 1500);
  if (!cleanText) return null;

  const locale = SUPPORTED_LANGUAGES[params.language]?.speechLocale || "hi-IN";

  if (cfg.ttsProvider === "sarvam" && process.env.SARVAM_API_KEY) {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": process.env.SARVAM_API_KEY,
      },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        inputs: [cleanText.slice(0, 500)],
        target_language_code: locale,
        speaker: process.env.SARVAM_TTS_SPEAKER || "meera",
        model: process.env.SARVAM_TTS_MODEL || "bulbul:v2",
        pace: Math.min(1.5, Math.max(0.6, params.pace ?? 1.0)),
      }),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.audios?.[0]) {
      throw new Error(`Sarvam TTS failed: ${data?.error?.message || res.status}`);
    }
    return {
      buffer: Buffer.from(data.audios[0], "base64"),
      mimeType: "audio/wav",
      provider: "sarvam:bulbul-v2",
    };
  }

  if (
    cfg.ttsProvider === "bhashini" &&
    process.env.BHASHINI_USER_ID &&
    process.env.BHASHINI_API_KEY
  ) {
    const inferenceUrl =
      process.env.BHASHINI_INFERENCE_URL ||
      "https://dhruva-api.bhashini.gov.in/services/inference/pipeline";
    const res = await fetch(inferenceUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        userID: process.env.BHASHINI_USER_ID,
        ulcaApiKey: process.env.BHASHINI_API_KEY,
      },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        pipelineTasks: [
          {
            taskType: "tts",
            config: {
              language: { sourceLanguage: params.language },
              gender: "female",
            },
          },
        ],
        inputData: { input: [{ source: cleanText.slice(0, 500) }] },
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    const b64 = data?.pipelineResponse?.[0]?.audio?.[0]?.audioContent;
    if (!res.ok || !b64) {
      throw new Error(`Bhashini TTS failed: HTTP ${res.status}`);
    }
    return {
      buffer: Buffer.from(b64, "base64"),
      mimeType: "audio/wav",
      provider: "bhashini:tts",
    };
  }

  // No Indic server TTS key configured; caller can route English to Kokoro or use browser Web Speech
  return null;
}

// ─── CANONICAL LESSON GRAPH BUILDER (TEXT + MULTIMODAL VISION + AUDIO/VIDEO) ──

function detectTechnicalTerms(pages: ExtractedPageText[]): LockedTerm[] {
  const termMap = new Map<string, LockedTerm>();
  const termRegex = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}|[A-Z]{2,6}(?:-[A-Z0-9]+)?)\b/g;
  const ignore = new Set([
    "The", "This", "That", "These", "Those", "Table", "Figure", "Chapter", "Section",
    "Page", "Note", "Notes", "Example", "Summary", "Introduction", "Conclusion", "PDF",
  ]);

  for (const page of pages) {
    let match: RegExpExecArray | null;
    while ((match = termRegex.exec(page.text)) !== null) {
      const candidate = match[1].trim();
      if (candidate.length < 3 || ignore.has(candidate)) continue;
      if (!termMap.has(candidate) && termMap.size < 14) {
        termMap.set(candidate, {
          term: candidate,
          category: "exam_term",
          definitionEn: `Core technical term introduced on page ${page.pageNumber} of the uploaded course lecture.`,
          firstPage: page.pageNumber,
        });
      }
    }
  }

  return Array.from(termMap.values());
}

export function buildSamplePhysiologyGraph(
  title = "Cardiac Cycle & Conduction System"
): CanonicalLessonGraph {
  return {
    version: 1,
    sourceLanguage: "en",
    subjectDomain: "Human Physiology (First-Year MBBS / Biology)",
    extractionMethod: "stub",
    extractedAt: new Date().toISOString(),
    pageCount: 2,
    wordCount: 265,
    extractedPages: [
      {
        pageNumber: 1,
        heading: `${title} — Electrical Conduction Pathway`,
        rawText:
          "The human heart contracts rhythmically because specialized myocardial cells generate spontaneous electrical impulses. The Sinoatrial (SA) Node in the upper right atrium acts as the natural pacemaker, firing at 70 to 80 beats per minute. Impulses spread across both atria, triggering atrial systole, and pause briefly at the Atrioventricular (AV) Node for about 0.1 seconds so the ventricles can fill completely with blood before contracting.",
        paragraphs: [
          {
            id: "p1-1",
            text: "The human heart contracts rhythmically because specialized myocardial cells generate spontaneous electrical impulses. The Sinoatrial (SA) Node in the upper right atrium acts as the natural pacemaker, firing at 70 to 80 beats per minute.",
          },
          {
            id: "p1-2",
            text: "Impulses spread across both atria, triggering atrial systole, and pause briefly at the Atrioventricular (AV) Node for about 0.1 seconds so the ventricles can fill completely with blood before contracting.",
          },
        ],
        diagrams: [
          {
            id: "diag-1",
            pageNumber: 1,
            title: "Figure 1.1: Cardiac Conduction Pathway",
            altSummary:
              "Schematic of the four-chamber heart tracing the electrical impulse from the SA node through the AV node, Bundle of His, bundle branches, and Purkinje fibers.",
            steps: [
              "Impulse originates in the Sinoatrial (SA) Node at the superior wall of the right atrium.",
              "Wavefront depolarizes right and left atria simultaneously.",
              "Signal slows for 0.1 seconds at the Atrioventricular (AV) Node to permit full ventricular filling.",
              "Impulse conducts rapidly down the Bundle of His and left/right bundle branches.",
              "Purkinje fibers excite ventricular myocardium from apex upward for efficient ejection.",
            ],
            spatialAudioScript:
              "Diagram overview: Trace the electrical path from top-right to bottom-up. Start at the Sinoatrial Node on the upper right atrium wall, move down-center to the Atrioventricular Node delay junction, travel straight down the septum along the Bundle of His, and sweep upward along the outer ventricular walls via Purkinje fibers.",
          },
        ],
      },
      {
        pageNumber: 2,
        heading: "Cardiac Output & Frank-Starling Mechanism",
        rawText:
          "Cardiac Output (CO) is the volume of blood pumped by each ventricle per minute, calculated as Heart Rate (HR) multiplied by Stroke Volume (SV). At rest, an average adult has a Heart Rate of 72 beats per minute and a Stroke Volume of 70 mL, producing a Cardiac Output of approximately 5.04 liters per minute. According to the Frank-Starling Law, increased venous return stretches ventricular muscle fibers (higher preload), increasing the force of contraction and Stroke Volume.",
        paragraphs: [
          {
            id: "p2-1",
            text: "Cardiac Output (CO) is the volume of blood pumped by each ventricle per minute, calculated as Heart Rate (HR) multiplied by Stroke Volume (SV). At rest, an average adult has a Heart Rate of 72 beats per minute and a Stroke Volume of 70 mL, producing a Cardiac Output of approximately 5.04 liters per minute.",
          },
          {
            id: "p2-2",
            text: "According to the Frank-Starling Law, increased venous return stretches ventricular muscle fibers (higher preload), increasing the force of contraction and Stroke Volume.",
          },
        ],
        diagrams: [
          {
            id: "diag-2",
            pageNumber: 2,
            title: "Figure 1.2: Frank-Starling Curve (Preload vs Stroke Volume)",
            altSummary:
              "Graph plotting End-Diastolic Volume (preload) on the horizontal axis against Stroke Volume on the vertical axis, showing a steep upward rise that plateaus at high stretch.",
            steps: [
              "Horizontal axis shows End-Diastolic Volume (venous return / preload).",
              "Vertical axis shows ventricular Stroke Volume in milliliters.",
              "As preload increases within physiological limits, Stroke Volume rises steeply.",
              "Beyond optimal sarcomere overlap, the curve flattens into a plateau.",
            ],
            spatialAudioScript:
              "Graph walkthrough: Follow the curve from bottom-left upward to the right. Increasing End-Diastolic Volume raises Stroke Volume sharply until optimal fiber stretch is reached, where the curve levels out.",
          },
        ],
      },
    ],
    captions: [
      {
        id: "cap-1",
        startSec: 0,
        endSec: 18,
        speaker: "Professor",
        text: "Notice why the AV node introduces a 0.1 second delay: without it, atria and ventricles would contract at the same instant.",
      },
      {
        id: "cap-2",
        startSec: 18,
        endSec: 36,
        speaker: "Professor",
        text: "Remember the formula for viva exams: Cardiac Output equals Heart Rate multiplied by Stroke Volume, roughly 5 liters per minute at rest.",
      },
    ],
    lockedTerms: [
      {
        term: "Sinoatrial (SA) Node",
        category: "anatomy",
        definitionEn: "Natural pacemaker cluster in the upper right atrium initiating each heartbeat.",
        pronunciationGuide: "sy-no-AY-tree-al node",
        firstPage: 1,
      },
      {
        term: "Atrioventricular (AV) Node",
        category: "anatomy",
        definitionEn: "Electrical relay between atria and ventricles that delays impulse transmission by ~0.1 s.",
        pronunciationGuide: "ay-tree-oh-ven-TRIK-yoo-ler node",
        firstPage: 1,
      },
      {
        term: "Cardiac Output (CO)",
        category: "physiology",
        definitionEn: "Volume of blood pumped by each ventricle per minute (CO = HR × SV, ~5 L/min at rest).",
        pronunciationGuide: "KAR-dee-ak OUT-put",
        firstPage: 2,
      },
      {
        term: "Stroke Volume (SV)",
        category: "physiology",
        definitionEn: "Blood ejected by one ventricle during a single contraction (~70 mL at rest).",
        pronunciationGuide: "strohk VOL-yoom",
        firstPage: 2,
      },
      {
        term: "Frank-Starling Law",
        category: "physiology",
        definitionEn: "Greater ventricular filling (preload) stretches myocardial fibers and boosts contraction force.",
        pronunciationGuide: "frank STAR-ling law",
        firstPage: 2,
      },
    ],
  };
}

/**
 * Multimodal Ingestion: Parses scanned Indian PDFs, textbook photos/diagrams,
 * or recorded lecture audio/video directly into a CanonicalLessonGraph.
 */
export async function ingestMediaToCanonicalGraph(params: {
  fileBuffer: Buffer;
  mimeType: string;
  filename: string;
  title: string;
  sourceLanguage?: SupportedLanguage;
}): Promise<CanonicalLessonGraph> {
  const cfg = getAIRouterConfig();
  if (!cfg.liveMode || cfg.ingestionProvider !== "gemini") {
    throw new Error(
      "Multimodal ingestion requires live Gemini vision/audio access (GEMINI_API_KEY)."
    );
  }

  const MAX_INLINE_BYTES = 18 * 1024 * 1024;
  if (params.fileBuffer.length > MAX_INLINE_BYTES) {
    throw new Error("File exceeds 18 MB inline multimodal limit.");
  }

  const isAudioOrVideo =
    params.mimeType.startsWith("audio/") || params.mimeType.startsWith("video/");

  const prompt = isAudioOrVideo
    ? [
        `Transcribe and structure this college lecture recording ("${params.title}").`,
        "Return ONLY valid JSON matching this schema:",
        JSON.stringify({
          subjectDomain: "string (e.g. Human Physiology, Computer Science)",
          extractedPages: [
            {
              pageNumber: 1,
              heading: "Topic heading",
              rawText: "Full clean transcript of this segment",
              paragraphs: [{ id: "p1-1", text: "Paragraph text" }],
              diagrams: [],
            },
          ],
          captions: [
            {
              id: "cap-1",
              startSec: 0,
              endSec: 15,
              speaker: "Professor",
              text: "Spoken caption cue",
            },
          ],
          lockedTerms: [
            {
              term: "Exact English technical term",
              category: "exam_term",
              definitionEn: "Concise 1-sentence academic definition",
              pronunciationGuide: "phonetic pronunciation",
              firstPage: 1,
            },
          ],
        }),
        "Keep all technical terminology accurate. Include accurate timestamps in seconds for captions.",
      ].join("\n")
    : [
        `Parse this college lecture document or scanned page ("${params.title}") into a structured canonical lesson graph.`,
        "Extract printed text page by page AND carefully describe every visual diagram, flowchart, chart, or labeled figure so a blind learner can follow it step by step.",
        "Return ONLY valid JSON matching this schema:",
        JSON.stringify({
          subjectDomain: "string (e.g. Human Physiology, Engineering, Commerce)",
          extractedPages: [
            {
              pageNumber: 1,
              heading: "Concise page or section heading",
              rawText: "Complete extracted text of page 1",
              paragraphs: [{ id: "p1-1", text: "Clean paragraph" }],
              diagrams: [
                {
                  id: "diag-1-1",
                  pageNumber: 1,
                  title: "Figure title or diagram name",
                  altSummary: "1-2 sentence overview",
                  steps: ["Step 1 in reading/logical order", "Step 2"],
                  spatialAudioScript: "Clear spoken spatial walkthrough for visually impaired learners",
                },
              ],
            },
          ],
          lockedTerms: [
            {
              term: "Exact English technical term",
              category: "exam_term",
              definitionEn: "Concise definition grounded in the document",
              pronunciationGuide: "phonetic pronunciation",
              firstPage: 1,
            },
          ],
        }),
        "Do NOT invent content absent from the file. Limit lockedTerms to the 5-12 most exam-critical terms.",
      ].join("\n");

  const { text } = await callGemini(
    [
      {
        inlineData: {
          mimeType: params.mimeType,
          data: params.fileBuffer.toString("base64"),
        },
      },
      { text: prompt },
    ],
    { jsonMode: true, timeoutMs: 60000 }
  );

  const parsed = safeParseJson<{
    subjectDomain?: string;
    extractedPages?: LessonPage[];
    captions?: LessonCaptionCue[];
    lockedTerms?: LockedTerm[];
  }>(text);

  const rawPages = Array.isArray(parsed.extractedPages) ? parsed.extractedPages : [];
  if (rawPages.length === 0) {
    throw new Error("Multimodal ingestion extracted zero readable pages from the upload.");
  }

  const normalizedPages: LessonPage[] = rawPages.map((p, idx) => {
    const pageNumber = Number(p.pageNumber) || idx + 1;
    const rawText = String(p.rawText || "").trim();
    const paragraphs =
      Array.isArray(p.paragraphs) && p.paragraphs.length > 0
        ? p.paragraphs
            .map((para, pIdx) => ({
              id: para.id || `p${pageNumber}-${pIdx + 1}`,
              text: String(para.text || "").trim(),
            }))
            .filter((para) => para.text.length > 0)
        : rawText
            .split(/\n{2,}/)
            .map((t, pIdx) => ({ id: `p${pageNumber}-${pIdx + 1}`, text: t.trim() }))
            .filter((para) => para.text.length > 0);

    const diagrams = Array.isArray(p.diagrams)
      ? p.diagrams.map((d, dIdx) => ({
          id: d.id || `diag-${pageNumber}-${dIdx + 1}`,
          pageNumber,
          title: String(d.title || `Diagram ${pageNumber}.${dIdx + 1}`),
          altSummary: String(d.altSummary || ""),
          steps: Array.isArray(d.steps) ? d.steps.map(String) : [],
          spatialAudioScript: String(d.spatialAudioScript || d.altSummary || ""),
        }))
      : [];

    return {
      pageNumber,
      heading: p.heading ? String(p.heading) : `Page ${pageNumber}`,
      rawText: rawText || paragraphs.map((x) => x.text).join("\n\n"),
      paragraphs,
      diagrams,
    };
  });

  const wordCount = normalizedPages.reduce(
    (sum, p) => sum + p.rawText.split(/\s+/).filter(Boolean).length,
    0
  );

  const captions: LessonCaptionCue[] = Array.isArray(parsed.captions)
    ? parsed.captions.map((c, idx) => ({
        id: c.id || `cap-${idx + 1}`,
        startSec: Math.max(0, Number(c.startSec) || idx * 15),
        endSec: Math.max(1, Number(c.endSec) || (idx + 1) * 15),
        speaker: c.speaker ? String(c.speaker) : undefined,
        text: String(c.text || "").trim(),
      }))
    : [];

  const lockedTerms: LockedTerm[] = Array.isArray(parsed.lockedTerms)
    ? parsed.lockedTerms
        .filter((t) => t && t.term)
        .slice(0, 16)
        .map((t) => ({
          term: String(t.term).trim(),
          category: t.category ? String(t.category) : "exam_term",
          definitionEn: String(t.definitionEn || "Exam-critical term from the source lecture."),
          pronunciationGuide: t.pronunciationGuide ? String(t.pronunciationGuide) : undefined,
          firstPage: Number(t.firstPage) || 1,
        }))
    : detectTechnicalTerms(
        normalizedPages.map((p) => ({ pageNumber: p.pageNumber, text: p.rawText }))
      );

  return {
    version: 1,
    sourceLanguage: params.sourceLanguage || "en",
    subjectDomain: parsed.subjectDomain || "Higher Education Coursework",
    extractionMethod: isAudioOrVideo ? "audio_stt" : "multimodal_vision",
    extractedAt: new Date().toISOString(),
    pageCount: normalizedPages.length,
    wordCount,
    extractedPages: normalizedPages,
    captions,
    lockedTerms,
  };
}

export async function extractCanonicalLesson(params: {
  title: string;
  pages: ExtractedPageText[];
  extractionMethod: CanonicalLessonGraph["extractionMethod"];
  sourceLanguage?: SupportedLanguage;
}): Promise<CanonicalLessonGraph> {
  const { title, pages, extractionMethod, sourceLanguage = "en" } = params;

  if (!pages || pages.length === 0) {
    return buildSamplePhysiologyGraph(title);
  }

  const extractedPages: LessonPage[] = pages.map((page) => {
    const rawParas = page.text
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p.length > 15);

    const firstLine = page.text.split("\n")[0]?.trim() || "";
    const heading =
      firstLine.length > 4 && firstLine.length < 95 ? firstLine : `Page ${page.pageNumber}`;

    const paragraphs = (rawParas.length > 0 ? rawParas : [page.text.trim()]).map((text, idx) => ({
      id: `p${page.pageNumber}-${idx + 1}`,
      text,
    }));

    const diagramMatches =
      page.text.match(/(?:Figure|Fig\.|Diagram|Chart|Flowchart)\s*[0-9.A-Za-z-]*[^\n.]*/gi) || [];
    const diagrams = diagramMatches.slice(0, 2).map((ref, idx) => ({
      id: `diag-${page.pageNumber}-${idx + 1}`,
      pageNumber: page.pageNumber,
      title: ref.trim(),
      altSummary: `Structured visual breakdown extracted for ${ref.trim()} on page ${page.pageNumber}.`,
      steps: [
        `Locate ${ref.trim()} on page ${page.pageNumber} of the lecture document.`,
        "Follow the labeled entities and directional relationships in reading order.",
        "Connect the visual flow back to the exam-critical terms highlighted in the passage.",
      ],
      spatialAudioScript: `Audio walkthrough for ${ref.trim()} on page ${page.pageNumber}: Follow the diagram from its primary input node through each labeled step in sequence.`,
    }));

    return {
      pageNumber: page.pageNumber,
      heading,
      rawText: page.text,
      paragraphs,
      diagrams,
    };
  });

  const wordCount = extractedPages.reduce(
    (sum, p) => sum + p.rawText.split(/\s+/).filter(Boolean).length,
    0
  );

  // Enrich locked terms with live LLM definitions when live mode is active (1 lightweight call)
  let lockedTerms = detectTechnicalTerms(pages);
  const cfg = getAIRouterConfig();
  if (cfg.liveMode && cfg.adaptationProvider !== "stub") {
    try {
      const sampleText = extractedPages
        .slice(0, 4)
        .map((p) => `[Page ${p.pageNumber}] ${p.rawText.slice(0, 1200)}`)
        .join("\n\n");
      const { text } = await callStructuredTextLLM(
        cfg.adaptationProvider,
        "You extract exam-critical academic terminology from Indian college lectures.",
        [
          `Lesson title: ${title}`,
          "Identify 5 to 10 exam-critical English technical terms from the text below.",
          'Return ONLY JSON: {"subjectDomain":"...","lockedTerms":[{"term":"...","category":"...","definitionEn":"...","pronunciationGuide":"...","firstPage":1}]}',
          "",
          sampleText,
        ].join("\n")
      );
      const parsed = safeParseJson<{ subjectDomain?: string; lockedTerms?: LockedTerm[] }>(text);
      if (Array.isArray(parsed.lockedTerms) && parsed.lockedTerms.length > 0) {
        lockedTerms = parsed.lockedTerms.slice(0, 14).map((t) => ({
          term: String(t.term).trim(),
          category: t.category ? String(t.category) : "exam_term",
          definitionEn: String(t.definitionEn || ""),
          pronunciationGuide: t.pronunciationGuide ? String(t.pronunciationGuide) : undefined,
          firstPage: Number(t.firstPage) || 1,
        }));
      }
      return {
        version: 1,
        sourceLanguage,
        subjectDomain: parsed.subjectDomain || "Higher Education Coursework",
        extractionMethod,
        extractedAt: new Date().toISOString(),
        pageCount: extractedPages.length,
        wordCount,
        extractedPages,
        captions: [],
        lockedTerms,
      };
    } catch (err: any) {
      console.warn("[AIRouter] Live glossary enrichment skipped, using heuristic terms:", err?.message);
    }
  }

  return {
    version: 1,
    sourceLanguage,
    subjectDomain: "Higher Education Coursework",
    extractionMethod,
    extractedAt: new Date().toISOString(),
    pageCount: extractedPages.length,
    wordCount,
    extractedPages,
    captions: [],
    lockedTerms,
  };
}

// ─── LANGUAGE ADAPTATION + FIDELITY AUDIT ─────────────────────────────────────

const LANG_PREFIX_HINTS: Record<
  SupportedLanguage,
  { intro: string; simplePrefix: string; termNote: string }
> = {
  hi: {
    intro: "सरल हिन्दी व्याख्या (English exam terms सुरक्षित):",
    simplePrefix: "संक्षिप्त और आसान समझ:",
    termNote: "परीक्षा में यही English term लिखें",
  },
  mr: {
    intro: "सोपे मराठी स्पष्टीकरण (English exam terms जसेच्या तसे):",
    simplePrefix: "थोडक्यात आणि सोप्या भाषेत:",
    termNote: "परीक्षेसाठी हाच English शब्द लक्षात ठेवा",
  },
  ta: {
    intro: "எளிய தமிழ் விளக்கம் (English exam terms மாற்றாமல்):",
    simplePrefix: "சுருக்கமான எளிய குறிப்பு:",
    termNote: "தேர்வில் இந்த English சொல்லைப் பயன்படுத்தவும்",
  },
  bn: {
    intro: "সহজ বাংলা ব্যাখ্যা (English exam terms অপরিবর্তিত):",
    simplePrefix: "সংক্ষিপ্ত ও সহজ নোট:",
    termNote: "পরীক্ষায় এই English পরিভাষাটি ব্যবহার করুন",
  },
  en: {
    intro: "Structured English Explanation (key terms highlighted):",
    simplePrefix: "Plain-language summary:",
    termNote: "Key exam term",
  },
};

function buildRichStubAdaptation(
  graph: CanonicalLessonGraph,
  targetLanguage: SupportedLanguage
): LanguageAdaptation {
  const hint = LANG_PREFIX_HINTS[targetLanguage] || LANG_PREFIX_HINTS.hi;
  const isPhysiologyStub =
    graph.extractionMethod === "stub" && graph.extractedPages[0]?.paragraphs[0]?.id === "p1-1";

  const sections: AdaptedLessonSection[] = graph.extractedPages.map((page, idx) => {
    const originalText = page.paragraphs.map((p) => p.text).join("\n\n");
    const pageTerms = graph.lockedTerms.filter((t) => t.firstPage === page.pageNumber);
    const termsForSection = (pageTerms.length > 0 ? pageTerms : graph.lockedTerms.slice(0, 3)).map(
      (t) => ({
        term: t.term,
        localizedNote: `${t.term} — ${hint.termNote}`,
        definitionEn: t.definitionEn,
        pronunciationGuide: t.pronunciationGuide,
      })
    );

    let bilingualText: string;
    let simplifiedText: string;

    if (isPhysiologyStub && targetLanguage === "hi" && idx === 0) {
      bilingualText =
        "मानव हृदय (human heart) एक निश्चित लय में धड़कता है क्योंकि विशेष myocardial cells अपने आप electrical impulses बनाते हैं। दाएं atrium के ऊपरी हिस्से में स्थित **Sinoatrial (SA) Node** प्राकृतिक pacemaker की तरह काम करता है और 70 से 80 beats per minute की गति से संकेत भेजता है।\n\nयह विद्युत संकेत दोनों atria में फैलकर atrial systole शुरू करता है, फिर **Atrioventricular (AV) Node** पर लगभग 0.1 seconds के लिए रुकता है ताकि ventricles संकुचन से पहले पूरी तरह रक्त से भर सकें।";
      simplifiedText =
        "1. **Sinoatrial (SA) Node** दिल का natural pacemaker है (70–80 beats/min)।\n2. संकेत पहले दोनों atria को संकुचित करता है (atrial systole)।\n3. **Atrioventricular (AV) Node** संकेत को 0.1 seconds रोकता है ताकि ventricles में पूरा खून भर सके।";
    } else if (isPhysiologyStub && targetLanguage === "hi" && idx === 1) {
      bilingualText =
        "**Cardiac Output (CO)** वह रक्त की मात्रा है जो हर ventricle एक मिनट में पंप करता है। इसका सूत्र है: **CO = Heart Rate (HR) × Stroke Volume (SV)**। आराम की स्थिति में 72 beats/min और 70 mL **Stroke Volume (SV)** से लगभग 5.04 liters/min Cardiac Output मिलता है।\n\n**Frank-Starling Law** के अनुसार, जब अधिक venous return के कारण ventricular muscle fibers खिंचते हैं (higher preload), तो संकुचन की ताकत और Stroke Volume दोनों बढ़ जाते हैं।";
      simplifiedText =
        "1. **Cardiac Output (CO)** = Heart Rate × **Stroke Volume (SV)** (आराम में ~5.04 L/min)।\n2. **Frank-Starling Law**: जितना ज्यादा खून ventricles में भरता है (preload), दिल उतनी ज्यादा ताकत से पंप करता है।";
    } else if (isPhysiologyStub && targetLanguage === "mr" && idx === 0) {
      bilingualText =
        "मानवी हृदय लयबद्ध पद्धतीने आकुंचन पावते कारण विशेष myocardial cells स्वतःहून electrical impulses तयार करतात. उजव्या atrium मधील **Sinoatrial (SA) Node** नैसर्गिक pacemaker म्हणून 70 ते 80 beats per minute वेगाने सिग्नल देतो.\n\nहा सिग्नल दोन्ही atria मध्ये पसरतो आणि **Atrioventricular (AV) Node** येथे सुमारे 0.1 seconds थांबतो, ज्यामुळे ventricles आकुंचनापूर्वी रक्ताने पूर्ण भरतात.";
      simplifiedText =
        "1. **Sinoatrial (SA) Node** हा नैसर्गिक pacemaker आहे (70–80 beats/min).\n2. **Atrioventricular (AV) Node** 0.1 seconds थांबा देतो जेणेकरून ventricles रक्ताने पूर्ण भरतील.";
    } else if (isPhysiologyStub && targetLanguage === "ta" && idx === 0) {
      bilingualText =
        "மனித இதயம் சீரான தாளத்தில் துடிக்கிறது, ஏனெனில் சிறப்பு myocardial cells தானாகவே electrical impulses உருவாக்குகின்றன. வலது atrium-இல் உள்ள **Sinoatrial (SA) Node** இயற்கை pacemaker-ஆக செயல்பட்டு நிமிடத்திற்கு 70 முதல் 80 முறை துடிப்பைத் தொடங்குகிறது.\n\nஇந்த மின் சமிக்ஞை **Atrioventricular (AV) Node**-இல் சுமார் 0.1 வினாடிகள் தாமதிக்கிறது, இதனால் ventricles சுருங்கும் முன் முழுமையாக இரத்தத்தால் நிரம்புகின்றன.";
      simplifiedText =
        "1. **Sinoatrial (SA) Node** இதயத்தின் இயற்கை pacemaker (70–80 beats/min).\n2. **Atrioventricular (AV) Node** 0.1 வினாடி தாமதம் தந்து ventricles நிரம்ப உதவுகிறது.";
    } else {
      const termList = termsForSection.map((t) => t.term).join(", ");
      const sentences = originalText.split(/(?<=[.!?])\s+/).filter(Boolean);
      const shortSummary = sentences.slice(0, 3).join(" ");
      bilingualText = `${hint.intro}\n\n${originalText}${
        termList ? `\n\n[Locked exam terms preserved: ${termList}]` : ""
      }`;
      simplifiedText = `${hint.simplePrefix}\n• ${shortSummary}`;
    }

    return {
      id: `sec-p${page.pageNumber}`,
      pageNumber: page.pageNumber,
      heading: page.heading,
      originalText,
      bilingualText,
      simplifiedText,
      inlineTerms: termsForSection,
      diagramNarrations: page.diagrams.map((d) => ({
        diagramId: d.id,
        pageNumber: d.pageNumber,
        title: d.title,
        spokenDescription: d.spatialAudioScript,
        stepsLocalized: d.steps,
      })),
    };
  });

  const firstSection = sections[0];
  const flags: FidelityFlag[] = firstSection
    ? [
        {
          id: `flag-${targetLanguage}-1`,
          sectionId: firstSection.id,
          pageNumber: firstSection.pageNumber,
          severity: "medium",
          reason: "invented_analogy",
          sourceExcerpt: firstSection.originalText.slice(0, 180),
          adaptedExcerpt: firstSection.bilingualText.slice(0, 190),
          explanation:
            "Verify that localized phrasing keeps exact numerical units and does not introduce informal analogies outside the uploaded lecture.",
          suggestedFix: firstSection.bilingualText,
          status: "pending",
        },
      ]
    : [];

  return {
    language: targetLanguage,
    provider: `stub-indic-router (${SUPPORTED_LANGUAGES[targetLanguage].recommendedAdapter})`,
    status: "READY_FOR_REVIEW",
    generatedAt: new Date().toISOString(),
    estimatedCostUsd: Number((0.004 + sections.length * 0.002).toFixed(4)),
    sections,
    fidelityAudit: {
      checkedAt: new Date().toISOString(),
      provider: "stub-fidelity-auditor",
      totalClaimsChecked: Math.max(4, sections.length * 4),
      flaggedCount: flags.length,
      resolvedCount: 0,
      flags,
    },
    derivedAssets: {
      audioPath: null,
      audioStatus: "PENDING",
      braillePath: null,
      brailleStatus: "PENDING",
      brailleGrade: "grade_1_ascii_brf",
      captionsStatus: graph.captions.length > 0 ? "COMPLETED" : "NOT_APPLICABLE",
      offlineBundleReady: false,
    },
  };
}

export async function adaptLessonToLanguage(
  graph: CanonicalLessonGraph,
  targetLanguage: SupportedLanguage
): Promise<LanguageAdaptation> {
  const cfg = getAIRouterConfig();

  if (!cfg.liveMode || cfg.adaptationProvider === "stub") {
    return buildRichStubAdaptation(graph, targetLanguage);
  }

  const langMeta = SUPPORTED_LANGUAGES[targetLanguage];
  const lockedTermsList = graph.lockedTerms.map((t) => t.term);
  let providerUsed: string = cfg.adaptationProvider;

  // Limit per-request pages to 10 in one pass to stay responsive and cost-capped
  const pagesToAdapt = graph.extractedPages.slice(0, 10);
  const sections: AdaptedLessonSection[] = [];

  for (const page of pagesToAdapt) {
    const originalText = page.paragraphs.map((p) => p.text).join("\n\n").slice(0, 4500);

    // Optional Bhashini direct NMT route when explicitly selected
    if (cfg.adaptationProvider === "bhashini" && targetLanguage !== graph.sourceLanguage) {
      const translated = await callBhashiniTranslate(
        originalText,
        graph.sourceLanguage,
        targetLanguage
      );
      providerUsed = "bhashini:nmt";
      sections.push({
        id: `sec-p${page.pageNumber}`,
        pageNumber: page.pageNumber,
        heading: page.heading,
        originalText,
        bilingualText: translated,
        simplifiedText: translated.split(/(?<=[।.!?])\s+/).slice(0, 4).join("\n"),
        inlineTerms: graph.lockedTerms
          .filter((t) => t.firstPage === page.pageNumber)
          .map((t) => ({
            term: t.term,
            localizedNote: LANG_PREFIX_HINTS[targetLanguage].termNote,
            definitionEn: t.definitionEn,
            pronunciationGuide: t.pronunciationGuide,
          })),
        diagramNarrations: page.diagrams.map((d) => ({
          diagramId: d.id,
          pageNumber: d.pageNumber,
          title: d.title,
          spokenDescription: d.spatialAudioScript,
          stepsLocalized: d.steps,
        })),
      });
      continue;
    }

    const systemPrompt = [
      `You are an academic subject translator for Indian colleges writing in pure, standard, natural ${langMeta.name} (${langMeta.nativeName}) in ${langMeta.script} script.`,
      "Never write casual Hinglish or leave everyday English words untranslated.",
      "Return strictly valid JSON with zero markdown wrappers.",
    ].join(" ");

    const userPrompt = [
      `Translate and adapt Page ${page.pageNumber} (${page.heading || "Lecture section"}) into proper, natural ${langMeta.name} (${langMeta.nativeName}) using ${langMeta.script} script.`,
      "Strict Rules:",
      `1. 'nativeText': Write 100% pure, fluent, idiomatic ${langMeta.name} prose in ${langMeta.script} script with ZERO English words mixed into sentences (proper standard academic ${langMeta.name} — never Hinglish).`,
      `2. 'bilingualText': Write fluent, proper ${langMeta.name} sentences in ${langMeta.script} script. Translate ALL ordinary prose, verbs, and everyday nouns into proper ${langMeta.name} — do NOT write Hinglish. ONLY for the specific locked exam terms listed below, keep the exact English term in parentheses right after its ${langMeta.name} form on first mention (for example: "हृदय निर्गम (Cardiac Output)").`,
      `3. 'simplifiedText': Short numbered bullets in clear, simple ${langMeta.name} (max 2 short sentences per bullet) tailored for dyslexia and ADHD learners, following the same proper-${langMeta.name} rule.`,
      "4. Preserve every numerical value, unit, and causal relationship exactly. Do NOT invent analogies or examples outside the source.",
      `Locked exam terms (ONLY these appear in English parentheses in bilingualText): ${lockedTermsList.join(", ") || "core syllabus terms"}.`,
      'Return JSON: {"nativeText":"...","bilingualText":"...","simplifiedText":"...","inlineTerms":[{"term":"...","localizedNote":"...","definitionEn":"...","pronunciationGuide":"..."}]}',
      "",
      "SOURCE PASSAGE:",
      originalText,
    ].join("\n");

    const { text, providerLabel } = await callStructuredTextLLM(
      cfg.adaptationProvider,
      systemPrompt,
      userPrompt
    );
    providerUsed = providerLabel;

    const parsed = safeParseJson<{
      nativeText?: string;
      bilingualText?: string;
      simplifiedText?: string;
      inlineTerms?: Array<{
        term: string;
        localizedNote: string;
        definitionEn: string;
        pronunciationGuide?: string;
      }>;
    }>(text);

    if (!parsed.bilingualText && !parsed.nativeText) {
      throw new Error(`Provider ${providerLabel} returned empty adaptation on page ${page.pageNumber}.`);
    }

    sections.push({
      id: `sec-p${page.pageNumber}`,
      pageNumber: page.pageNumber,
      heading: page.heading,
      originalText,
      nativeText: String(parsed.nativeText || parsed.bilingualText).trim(),
      bilingualText: String(parsed.bilingualText || parsed.nativeText).trim(),
      simplifiedText: String(parsed.simplifiedText || parsed.nativeText || parsed.bilingualText).trim(),
      inlineTerms: Array.isArray(parsed.inlineTerms)
        ? parsed.inlineTerms.filter((t) => t && t.term)
        : [],
      diagramNarrations: page.diagrams.map((d) => ({
        diagramId: d.id,
        pageNumber: d.pageNumber,
        title: d.title,
        spokenDescription: d.spatialAudioScript,
        stepsLocalized: d.steps,
      })),
    });
  }

  const fidelityAudit = await auditAdaptationFidelity(graph, sections, targetLanguage);

  return {
    language: targetLanguage,
    provider: providerUsed,
    status: "READY_FOR_REVIEW",
    generatedAt: new Date().toISOString(),
    estimatedCostUsd: Number((0.0018 * sections.length + 0.0012).toFixed(4)),
    sections,
    fidelityAudit,
    derivedAssets: {
      audioPath: null,
      audioStatus: "PENDING",
      braillePath: null,
      brailleStatus: "PENDING",
      brailleGrade: "grade_1_ascii_brf",
      captionsStatus: graph.captions.length > 0 ? "COMPLETED" : "NOT_APPLICABLE",
      offlineBundleReady: false,
    },
  };
}

async function auditAdaptationFidelity(
  _graph: CanonicalLessonGraph,
  sections: AdaptedLessonSection[],
  targetLanguage: SupportedLanguage
): Promise<LanguageAdaptation["fidelityAudit"]> {
  const cfg = getAIRouterConfig();

  if (!cfg.liveMode || cfg.fidelityProvider === "stub") {
    return {
      checkedAt: new Date().toISOString(),
      provider: "stub-fidelity-auditor",
      totalClaimsChecked: Math.max(4, sections.length * 4),
      flaggedCount: 0,
      resolvedCount: 0,
      flags: [],
    };
  }

  const systemPrompt =
    "You are a strict academic fact-checker auditing AI-adapted Indian college lectures against their original source text. Return ONLY valid JSON.";

  const userPrompt = [
    `Compare each ${SUPPORTED_LANGUAGES[targetLanguage].name} adaptation against its original English source passage.`,
    "Flag genuine risks: invented analogies not present in the source, altered numbers/units, dropped English exam terms, or factual/clinical inaccuracies.",
    "If a passage is fully faithful, return an empty flags array (do not invent fake errors).",
    'Return ONLY JSON: {"totalClaimsChecked": number, "flags": [{"id":"f1","sectionId":"...","pageNumber":1,"severity":"high|medium|low","reason":"invented_analogy|altered_number|dropped_term|clinical_inaccuracy|unsupported_claim","sourceExcerpt":"...","adaptedExcerpt":"...","explanation":"...","suggestedFix":"..."}]}',
    "",
    JSON.stringify(
      sections.map((s) => ({
        sectionId: s.id,
        pageNumber: s.pageNumber,
        originalText: s.originalText.slice(0, 1800),
        bilingualText: s.bilingualText.slice(0, 1800),
      }))
    ),
  ].join("\n");

  const { text, providerLabel } = await callStructuredTextLLM(
    cfg.fidelityProvider,
    systemPrompt,
    userPrompt
  );

  const parsed = safeParseJson<{ totalClaimsChecked?: number; flags?: any[] }>(text);
  const validReasons = new Set([
    "invented_analogy",
    "altered_number",
    "dropped_term",
    "clinical_inaccuracy",
    "unsupported_claim",
  ]);

  const flags: FidelityFlag[] = (parsed.flags || []).map((f, idx) => ({
    id: f.id || `flag-${targetLanguage}-${idx + 1}`,
    sectionId: f.sectionId || sections[0]?.id || "sec-p1",
    pageNumber: Number(f.pageNumber) || 1,
    severity: ["high", "medium", "low"].includes(f.severity) ? f.severity : "medium",
    reason: validReasons.has(f.reason) ? f.reason : "unsupported_claim",
    sourceExcerpt: String(f.sourceExcerpt || "").slice(0, 320),
    adaptedExcerpt: String(f.adaptedExcerpt || "").slice(0, 320),
    explanation: String(f.explanation || "Check accuracy against original source."),
    suggestedFix: f.suggestedFix ? String(f.suggestedFix) : undefined,
    status: "pending",
  }));

  return {
    checkedAt: new Date().toISOString(),
    provider: providerLabel,
    totalClaimsChecked: Math.max(sections.length * 3, Number(parsed.totalClaimsChecked) || 0),
    flaggedCount: flags.length,
    resolvedCount: 0,
    flags,
  };
}

// ─── ACTIVE-RECALL BILINGUAL EXAM COACH ───────────────────────────────────────

export function generateExamCoachQuestions(
  graph: CanonicalLessonGraph,
  language: SupportedLanguage
): ExamCoachQuestion[] {
  const isPhysiologyStub =
    graph.extractionMethod === "stub" && graph.extractedPages[0]?.paragraphs[0]?.id === "p1-1";

  if (isPhysiologyStub) {
    return [
      {
        id: "q-av-delay",
        pageNumber: 1,
        promptEn:
          "Explain the role of the Sinoatrial (SA) Node and why the electrical impulse pauses at the Atrioventricular (AV) Node.",
        promptLocalized:
          language === "hi"
            ? "Sinoatrial (SA) Node की भूमिका समझाइए और बताइए कि Atrioventricular (AV) Node पर विद्युत संकेत लगभग 0.1 सेकंड के लिए क्यों रुकता है?"
            : language === "mr"
              ? "Sinoatrial (SA) Node चे कार्य स्पष्ट करा आणि Atrioventricular (AV) Node वर सिग्नल 0.1 सेकंद का थांबतो ते सांगा."
              : undefined,
        language,
        expectedConcepts: [
          "SA node acts as natural pacemaker firing at 70-80 beats/min",
          "Impulse triggers atrial systole across both atria",
          "AV node introduces ~0.1 second delay",
          "Allows ventricles to fill completely with blood before contracting",
        ],
        keyTerms: ["Sinoatrial (SA) Node", "Atrioventricular (AV) Node", "atrial systole", "0.1 seconds"],
        maxMarks: 5,
        difficulty: "core",
      },
      {
        id: "q-cardiac-output",
        pageNumber: 2,
        promptEn:
          "Define Cardiac Output (CO) with resting values and state how the Frank-Starling Law affects Stroke Volume.",
        promptLocalized:
          language === "hi"
            ? "Cardiac Output (CO) की परिभाषा और resting मान बताइए, तथा समझाइए कि Frank-Starling Law का Stroke Volume पर क्या प्रभाव पड़ता है?"
            : undefined,
        language,
        expectedConcepts: [
          "Cardiac Output = Heart Rate multiplied by Stroke Volume",
          "Resting values: ~72 bpm × 70 mL ≈ 5.04 L/min",
          "Increased venous return raises preload and stretches ventricular fibers",
          "Greater stretch increases contraction force and Stroke Volume",
        ],
        keyTerms: ["Cardiac Output (CO)", "Stroke Volume (SV)", "Frank-Starling Law", "preload"],
        maxMarks: 5,
        difficulty: "viva",
      },
    ];
  }

  return graph.extractedPages.slice(0, 3).map((page, idx) => {
    const pageTerms = graph.lockedTerms
      .filter((t) => t.firstPage === page.pageNumber)
      .map((t) => t.term);
    const keyTerms =
      pageTerms.length > 0
        ? pageTerms.slice(0, 4)
        : graph.lockedTerms.slice(0, 3).map((t) => t.term);

    return {
      id: `q-page-${page.pageNumber}`,
      pageNumber: page.pageNumber,
      promptEn: `In your own words, explain the core mechanism or principle covered in "${
        page.heading || `Page ${page.pageNumber}`
      }"${keyTerms.length > 0 ? ` using the terms: ${keyTerms.join(", ")}` : ""}.`,
      promptLocalized:
        language === "hi"
          ? `अपनी भाषा (हिन्दी या Hinglish) में "${page.heading || `Page ${page.pageNumber}`}" का मुख्य सिद्धांत समझाइए।`
          : language === "mr"
            ? `तुमच्या सोप्या मराठीत किंवा इंग्रजी शब्दांसह "${page.heading || `Page ${page.pageNumber}`}" चे मुख्य तत्त्व स्पष्ट करा.`
            : undefined,
      language,
      expectedConcepts: page.paragraphs.slice(0, 3).map((p) => p.text.slice(0, 140)),
      keyTerms,
      maxMarks: 5,
      difficulty: idx === 0 ? "core" : "application",
    };
  });
}

export async function evaluateExamCoachAnswer(params: {
  graph: CanonicalLessonGraph;
  question: ExamCoachQuestion;
  studentLanguage: SupportedLanguage;
  studentAnswer: string;
}): Promise<ExamCoachFeedback> {
  const { graph, question, studentLanguage, studentAnswer } = params;
  const cfg = getAIRouterConfig();

  const sourcePage =
    graph.extractedPages.find((p) => p.pageNumber === question.pageNumber) ||
    graph.extractedPages[0];

  if (cfg.liveMode && cfg.coachProvider !== "stub") {
    const langMeta = SUPPORTED_LANGUAGES[studentLanguage];
    const systemPrompt =
      "You are an empathetic Indian college exam coach helping regional-medium students master English university exams. Return ONLY valid JSON.";
    const userPrompt = [
      `A student answered in ${langMeta.name} (${langMeta.nativeName}), code-mixed Hinglish, or English.`,
      "Grade conceptual understanding strictly against the approved source passage WITHOUT penalizing rough English grammar or regional phrasing.",
      "Then write a crisp formal English university exam answer and sentence bridges showing how to turn their idea into exam-ready English.",
      'Return ONLY JSON: {"conceptualScore":0-100,"englishReadinessScore":0-100,"verdict":"strong|partial|needs_review","matchedConcepts":["..."],"missingConcepts":["..."],"feedbackInStudentLanguage":"...","modelEnglishAnswer":"...","sentenceBridges":[{"studentIdea":"...","examEnglish":"..."}],"sourcePageCitations":[1]}',
      "",
      `QUESTION: ${question.promptEn}`,
      `EXPECTED CONCEPTS: ${question.expectedConcepts.join("; ")}`,
      `KEY ENGLISH TERMS: ${question.keyTerms.join(", ")}`,
      `APPROVED SOURCE (Page ${sourcePage?.pageNumber || 1}): ${(sourcePage?.rawText || "").slice(0, 2200)}`,
      `STUDENT ANSWER: ${studentAnswer}`,
    ].join("\n");

    const { text, providerLabel } = await callStructuredTextLLM(
      cfg.coachProvider,
      systemPrompt,
      userPrompt
    );
    const parsed = safeParseJson<Partial<ExamCoachFeedback>>(text);
    const conceptualScore = Math.min(100, Math.max(0, Math.round(Number(parsed.conceptualScore) || 0)));
    const englishReadinessScore = Math.min(
      100,
      Math.max(0, Math.round(Number(parsed.englishReadinessScore) || 0))
    );
    const verdict: ExamCoachFeedback["verdict"] =
      parsed.verdict && ["strong", "partial", "needs_review"].includes(parsed.verdict)
        ? parsed.verdict
        : conceptualScore >= 75
          ? "strong"
          : conceptualScore >= 45
            ? "partial"
            : "needs_review";

    return {
      conceptualScore,
      englishReadinessScore,
      verdict,
      matchedConcepts: Array.isArray(parsed.matchedConcepts) ? parsed.matchedConcepts.map(String) : [],
      missingConcepts: Array.isArray(parsed.missingConcepts) ? parsed.missingConcepts.map(String) : [],
      feedbackInStudentLanguage: String(
        parsed.feedbackInStudentLanguage ||
          "Review the missing points and compare your phrasing with the model English answer."
      ),
      modelEnglishAnswer: String(parsed.modelEnglishAnswer || sourcePage?.rawText || ""),
      sentenceBridges: Array.isArray(parsed.sentenceBridges)
        ? parsed.sentenceBridges.map((b: any) => ({
            studentIdea: String(b?.studentIdea || ""),
            examEnglish: String(b?.examEnglish || ""),
          }))
        : [],
      sourcePageCitations:
        Array.isArray(parsed.sourcePageCitations) && parsed.sourcePageCitations.length > 0
          ? parsed.sourcePageCitations.map(Number)
          : [question.pageNumber],
      provider: providerLabel,
    };
  }

  // Deterministic keyword/concept overlap rubric for offline stub mode
  const normalized = studentAnswer.toLowerCase();
  const matchedConcepts: string[] = [];
  const missingConcepts: string[] = [];

  for (const concept of question.expectedConcepts) {
    const keywords = concept
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const hits = keywords.filter((kw) => normalized.includes(kw));
    if (hits.length >= Math.max(1, Math.min(2, keywords.length))) {
      matchedConcepts.push(concept);
    } else {
      missingConcepts.push(concept);
    }
  }

  const termHits = question.keyTerms.filter((t) =>
    normalized.includes(t.toLowerCase().split(" ")[0])
  );
  const baseRatio =
    question.expectedConcepts.length > 0
      ? matchedConcepts.length / question.expectedConcepts.length
      : 0.5;
  const termBonus =
    question.keyTerms.length > 0 ? (termHits.length / question.keyTerms.length) * 20 : 10;
  const conceptualScore = Math.min(100, Math.max(25, Math.round(baseRatio * 80 + termBonus)));

  const asciiWords = studentAnswer.match(/[A-Za-z]{3,}/g)?.length || 0;
  const totalWords = studentAnswer.trim().split(/\s+/).filter(Boolean).length || 1;
  const englishRatio = Math.min(1, asciiWords / totalWords);
  const englishReadinessScore = Math.min(
    95,
    Math.max(20, Math.round(conceptualScore * 0.65 + englishRatio * 30))
  );

  const verdict: ExamCoachFeedback["verdict"] =
    conceptualScore >= 75 ? "strong" : conceptualScore >= 45 ? "partial" : "needs_review";

  const feedbackInStudentLanguage =
    studentLanguage === "hi"
      ? verdict === "strong"
        ? "आपकी अवधारणा (concept) बिल्कुल सही है। अब नीचे दिए गए formal English answer की संरचना का अभ्यास करें ताकि परीक्षा में पूरे अंक मिलें।"
        : `आपने मुख्य विचार पकड़ा है, लेकिन ये बिंदु अभी छूट रहे हैं: ${missingConcepts
            .slice(0, 2)
            .join("; ")}। अपनी भाषा में समझ स्पष्ट होने के बाद नीचे दिए गए English वाक्य देखें।`
      : verdict === "strong"
        ? "Your core concept matches the approved lecture well. Focus on locking in the formal English phrasing below for full exam marks."
        : `You captured part of the mechanism, but missed: ${missingConcepts
            .slice(0, 2)
            .join("; ")}. Review Page ${question.pageNumber} and practice the formal English structure below.`;

  const modelEnglishAnswer = sourcePage?.rawText || question.expectedConcepts.join(". ") + ".";

  return {
    conceptualScore,
    englishReadinessScore,
    verdict,
    matchedConcepts,
    missingConcepts,
    feedbackInStudentLanguage,
    modelEnglishAnswer,
    sentenceBridges: [
      {
        studentIdea: studentAnswer.slice(0, 140),
        examEnglish: modelEnglishAnswer.split(/(?<=[.!?])\s+/).slice(0, 2).join(" "),
      },
    ],
    sourcePageCitations: [question.pageNumber],
    provider: "stub-rubric-coach",
  };
}
