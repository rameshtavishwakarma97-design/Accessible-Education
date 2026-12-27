import { z } from "zod";

// ─── SUPPORTED LANGUAGES ──────────────────────────────────────────────────────

export const SUPPORTED_LANGUAGE_CODES = ["en", "hi", "mr", "ta", "bn"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGE_CODES)[number];

export interface LanguageMeta {
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  speechLocale: string;
  script: string;
  recommendedAdapter: string;
}

export const SUPPORTED_LANGUAGES: Record<SupportedLanguage, LanguageMeta> = {
  en: {
    code: "en",
    name: "English",
    nativeName: "English",
    speechLocale: "en-IN",
    script: "Latin",
    recommendedAdapter: "gemini / kokoro-82m",
  },
  hi: {
    code: "hi",
    name: "Hindi",
    nativeName: "हिन्दी",
    speechLocale: "hi-IN",
    script: "Devanagari",
    recommendedAdapter: "indic-router (sarvam / bhashini / gemini)",
  },
  mr: {
    code: "mr",
    name: "Marathi",
    nativeName: "मराठी",
    speechLocale: "mr-IN",
    script: "Devanagari",
    recommendedAdapter: "indic-router (sarvam / bhashini / gemini)",
  },
  ta: {
    code: "ta",
    name: "Tamil",
    nativeName: "தமிழ்",
    speechLocale: "ta-IN",
    script: "Tamil",
    recommendedAdapter: "indic-router (sarvam / bhashini / gemini)",
  },
  bn: {
    code: "bn",
    name: "Bengali",
    nativeName: "বাংলা",
    speechLocale: "bn-IN",
    script: "Bengali",
    recommendedAdapter: "indic-router (sarvam / bhashini / gemini)",
  },
};

// ─── MODULAR ACCESSIBILITY & LANGUAGE PREFERENCES ─────────────────────────────

export type BilingualDisplayMode = "single" | "side_by_side" | "inline_terms";
export type ReadingDepthMode = "original" | "simplified";
export type HighContrastTheme = "off" | "dark_high_contrast" | "yellow_on_black";
export type AccessibilityPresetId =
  | "custom"
  | "bilingual_study"
  | "screen_reader"
  | "dyslexia_adhd"
  | "low_vision"
  | "hearing_support"
  | "motor_voice";

export interface ModularUserPreferences {
  // Legacy fields preserved for full backward compatibility
  fontSize: number;
  ttsSpeed: number;
  extendedTimeMultiplier: number;
  contrastMode: boolean;
  screenReader?: string;
  brailleDisplay?: string;
  preferredNotification?: string[];
  aacDeviceModel?: string;
  voiceEnabled?: boolean;

  // Modular GHCI 27 fields (independent layers, no diagnosis required)
  primaryLanguage?: SupportedLanguage;
  secondaryLanguage?: SupportedLanguage;
  bilingualMode?: BilingualDisplayMode;
  readingDepth?: ReadingDepthMode;
  dyslexiaFont?: boolean;
  lineSpacing?: number;
  highContrastTheme?: HighContrastTheme;
  captionsEnabled?: boolean;
  brailleReady?: boolean;
  voiceNavigationEnabled?: boolean;
  offlineAutoDownload?: boolean;
  activePreset?: AccessibilityPresetId;
}

export const DEFAULT_MODULAR_PREFERENCES: Required<
  Pick<
    ModularUserPreferences,
    | "fontSize"
    | "ttsSpeed"
    | "extendedTimeMultiplier"
    | "contrastMode"
    | "voiceEnabled"
    | "primaryLanguage"
    | "secondaryLanguage"
    | "bilingualMode"
    | "readingDepth"
    | "dyslexiaFont"
    | "lineSpacing"
    | "highContrastTheme"
    | "captionsEnabled"
    | "brailleReady"
    | "voiceNavigationEnabled"
    | "offlineAutoDownload"
    | "activePreset"
  >
> = {
  fontSize: 1.0,
  ttsSpeed: 1.0,
  extendedTimeMultiplier: 1.0,
  contrastMode: false,
  voiceEnabled: false,
  primaryLanguage: "hi",
  secondaryLanguage: "en",
  bilingualMode: "side_by_side",
  readingDepth: "original",
  dyslexiaFont: false,
  lineSpacing: 1.6,
  highContrastTheme: "off",
  captionsEnabled: false,
  brailleReady: false,
  voiceNavigationEnabled: false,
  offlineAutoDownload: false,
  activePreset: "custom",
};

export interface AccessibilityPreset {
  id: AccessibilityPresetId;
  label: string;
  description: string;
  patch: Partial<ModularUserPreferences>;
}

export const ACCESSIBILITY_PRESETS: AccessibilityPreset[] = [
  {
    id: "bilingual_study",
    label: "Regional + English Bilingual",
    description: "Conversational Hindi explanations with exam-critical English terms locked inline.",
    patch: {
      primaryLanguage: "hi",
      secondaryLanguage: "en",
      bilingualMode: "side_by_side",
      readingDepth: "original",
      activePreset: "bilingual_study",
    },
  },
  {
    id: "screen_reader",
    label: "Screen Reader + Braille",
    description: "Audio-first playback, spoken diagram descriptions, Braille BRF export, and push-to-talk voice controls.",
    patch: {
      brailleReady: true,
      voiceNavigationEnabled: true,
      voiceEnabled: true,
      ttsSpeed: 1.15,
      activePreset: "screen_reader",
    },
  },
  {
    id: "dyslexia_adhd",
    label: "Simplified + Dyslexia Spacing",
    description: "Short grounded explanations, wider line spacing, dyslexia-friendly typography, and 1.5x exam time.",
    patch: {
      readingDepth: "simplified",
      dyslexiaFont: true,
      lineSpacing: 1.9,
      fontSize: 1.15,
      extendedTimeMultiplier: 1.5,
      activePreset: "dyslexia_adhd",
    },
  },
  {
    id: "low_vision",
    label: "High Contrast + Large Type",
    description: "WCAG AAA yellow-on-black contrast, 1.4x font scaling, and spoken diagram narrations.",
    patch: {
      contrastMode: true,
      highContrastTheme: "yellow_on_black",
      fontSize: 1.4,
      lineSpacing: 1.8,
      activePreset: "low_vision",
    },
  },
  {
    id: "hearing_support",
    label: "Captions + Visual Notes",
    description: "Synchronized lecture captions and structured text transcripts enabled by default.",
    patch: {
      captionsEnabled: true,
      bilingualMode: "inline_terms",
      activePreset: "hearing_support",
    },
  },
  {
    id: "motor_voice",
    label: "Hands-Free Voice Control",
    description: "Push-to-talk voice commands with automatic audio pausing and keyboard shortcuts.",
    patch: {
      voiceNavigationEnabled: true,
      voiceEnabled: true,
      extendedTimeMultiplier: 1.5,
      activePreset: "motor_voice",
    },
  },
];

// ─── CANONICAL LESSON GRAPH (EXTRACTED ONCE PER UPLOAD) ───────────────────────

interface LessonParagraph {
  id: string;
  text: string;
}

interface LessonDiagram {
  id: string;
  pageNumber: number;
  title: string;
  altSummary: string;
  steps: string[];
  spatialAudioScript: string;
}

export interface LessonPage {
  pageNumber: number;
  heading?: string;
  rawText: string;
  paragraphs: LessonParagraph[];
  diagrams: LessonDiagram[];
}

export interface LockedTerm {
  term: string;
  category?: string;
  definitionEn: string;
  pronunciationGuide?: string;
  firstPage: number;
}

export interface LessonCaptionCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
}

export interface CanonicalLessonGraph {
  version: 1;
  sourceLanguage: SupportedLanguage;
  subjectDomain: string;
  extractionMethod:
    | "pdf_text"
    | "docx_text"
    | "plain_text"
    | "multimodal_vision"
    | "audio_stt"
    | "stub";
  extractedAt: string;
  pageCount: number;
  wordCount: number;
  extractedPages: LessonPage[];
  captions: LessonCaptionCue[];
  lockedTerms: LockedTerm[];
}

// ─── FIDELITY AUDIT & LANGUAGE ADAPTATION ─────────────────────────────────────

type FidelityFlagSeverity = "high" | "medium" | "low";
type FidelityFlagReason =
  | "invented_analogy"
  | "altered_number"
  | "dropped_term"
  | "clinical_inaccuracy"
  | "unsupported_claim";
type FidelityFlagStatus = "pending" | "approved_as_is" | "edited" | "rejected";

export interface FidelityFlag {
  id: string;
  sectionId: string;
  pageNumber: number;
  severity: FidelityFlagSeverity;
  reason: FidelityFlagReason;
  sourceExcerpt: string;
  adaptedExcerpt: string;
  explanation: string;
  suggestedFix?: string;
  status: FidelityFlagStatus;
  editedText?: string;
  resolvedAt?: string;
}

export interface InlineTermNote {
  term: string;
  localizedNote: string;
  definitionEn: string;
  pronunciationGuide?: string;
}

interface DiagramNarration {
  diagramId: string;
  pageNumber: number;
  title: string;
  spokenDescription: string;
  stepsLocalized: string[];
}

export interface AdaptedLessonSection {
  id: string;
  pageNumber: number;
  heading?: string;
  originalText: string;
  /** Pure, natural regional-language prose (no Hinglish mixing) */
  nativeText?: string;
  /** Natural regional-language prose keeping ONLY locked exam-critical English terms inline */
  bilingualText: string;
  /** Short, dyslexia- and ADHD-friendly bulleted notes in the target language */
  simplifiedText: string;
  inlineTerms: InlineTermNote[];
  diagramNarrations: DiagramNarration[];
}

interface FidelityAuditSummary {
  checkedAt: string;
  provider: string;
  totalClaimsChecked: number;
  flaggedCount: number;
  resolvedCount: number;
  flags: FidelityFlag[];
  reviewDurationSec?: number;
  reviewedByTeacherId?: string;
  approvedAt?: string;
}

interface DerivedAssetStatus {
  audioPath?: string | null;
  audioStatus: "PENDING" | "COMPLETED" | "FAILED";
  braillePath?: string | null;
  brailleStatus: "PENDING" | "COMPLETED" | "FAILED";
  brailleGrade?: "grade_1_ascii_brf";
  captionsStatus?: "PENDING" | "COMPLETED" | "NOT_APPLICABLE";
  offlineBundleReady: boolean;
  generatedAt?: string;
}

type AdaptationStatus =
  | "PENDING"
  | "PROCESSING"
  | "READY_FOR_REVIEW"
  | "APPROVED"
  | "FAILED";

export interface LanguageAdaptation {
  language: SupportedLanguage;
  provider: string;
  status: AdaptationStatus;
  errorMessage?: string;
  generatedAt: string;
  estimatedCostUsd: number;
  sections: AdaptedLessonSection[];
  fidelityAudit: FidelityAuditSummary;
  derivedAssets: DerivedAssetStatus;
}

// ─── ACTIVE-RECALL BILINGUAL EXAM COACH ───────────────────────────────────────

export interface ExamCoachQuestion {
  id: string;
  pageNumber: number;
  promptEn: string;
  promptLocalized?: string;
  language: SupportedLanguage;
  expectedConcepts: string[];
  keyTerms: string[];
  maxMarks: number;
  difficulty: "core" | "application" | "viva";
}

export interface ExamCoachFeedback {
  conceptualScore: number; // 0 - 100 (strictly concept accuracy, ignores English grammar)
  englishReadinessScore: number; // 0 - 100 (exam-ready English phrasing)
  verdict: "strong" | "partial" | "needs_review";
  matchedConcepts: string[];
  missingConcepts: string[];
  feedbackInStudentLanguage: string;
  modelEnglishAnswer: string;
  sentenceBridges: Array<{
    studentIdea: string;
    examEnglish: string;
  }>;
  sourcePageCitations: number[];
  provider: string;
}

// ─── OFFLINE STUDY PACK BUNDLE (PWA / INDEXEDDB) ──────────────────────────────

export interface OfflineStudyBundle {
  bundleVersion: 1;
  contentId: string;
  title: string;
  courseOfferingId: string;
  language: SupportedLanguage;
  exportedAt: string;
  approvedAt?: string;
  approximateSizeKb: number;
  sections: AdaptedLessonSection[];
  lockedTerms: LockedTerm[];
  captions: LessonCaptionCue[];
  brailleAsciiBrf: string;
  brailleUnicodePreview: string;
  practiceQuestions: ExamCoachQuestion[];
}

// ─── PILOT & ERP GOVERNANCE TELEMETRY ─────────────────────────────────────────

export interface PilotMetricsSummary {
  totalPublishedLessons: number;
  totalApprovedAdaptations: number;
  languagesCovered: SupportedLanguage[];
  totalFidelityFlagsCaught: number;
  totalFidelityFlagsResolved: number;
  averageTeacherReviewSec: number;
  averageEstimatedCostUsd: number;
  totalExamCoachAttempts: number;
  averageConceptualScore: number;
  averageEnglishReadinessScore: number;
  attemptsByLanguage: Record<string, number>;
}

// ─── ZOD VALIDATION SCHEMAS FOR NEW API ENDPOINTS ─────────────────────────────

export const adaptRequestSchema = z.object({
  targetLanguage: z.enum(SUPPORTED_LANGUAGE_CODES),
  forceRegenerate: z.boolean().optional().default(false),
});

export const reviewAdaptationSchema = z.object({
  action: z.enum(["resolve_flag", "approve_all", "reject_all"]),
  flagId: z.string().optional(),
  flagStatus: z.enum(["approved_as_is", "edited", "rejected"]).optional(),
  editedText: z.string().optional(),
  sectionEdits: z
    .array(
      z.object({
        sectionId: z.string(),
        bilingualText: z.string().optional(),
        simplifiedText: z.string().optional(),
      })
    )
    .optional(),
  reviewDurationSec: z.number().int().min(0).max(86400).optional(),
});

export const examCoachEvaluateSchema = z.object({
  questionId: z.string().min(1),
  studentLanguage: z.enum(SUPPORTED_LANGUAGE_CODES).default("hi"),
  studentAnswer: z.string().min(2, "Please provide an answer by voice or text."),
  inputMode: z.enum(["text", "voice"]).default("text"),
  durationSec: z.number().int().min(0).max(3600).optional(),
});

export function deriveFormatStatuses(
  item: any,
  options?: { forReviewer?: boolean }
): Record<string, string> {
  const isReady = (s?: string | null) => s === "COMPLETED" || s === "APPROVED";
  const avail = (item?.availableFormats as Record<string, any> | null) || {};
  const adaptations =
    (item?.languageAdaptations as Record<string, LanguageAdaptation> | null) || {};
  const adaptationValues = Object.values(adaptations).filter(Boolean);
  const approvedAdaptations = adaptationValues.filter((a) => a.status === "APPROVED");
  const hasApprovedAdaptation = approvedAdaptations.length > 0;
  const hasReviewableAdaptation = adaptationValues.some(
    (a) => a.status === "APPROVED" || a.status === "READY_FOR_REVIEW"
  );
  const hasCanonicalGraph = Boolean((item?.canonicalGraph as any)?.extractedPages?.length);
  const legacyFormats: string[] = Array.isArray(item?.formats) ? item.formats : [];

  const resolve = (
    primaryStatus: string | null | undefined,
    availKey: string,
    legacyKey: string,
    extraReady: boolean
  ): string => {
    if (isReady(primaryStatus) || isReady(avail[availKey]?.status) || extraReady) {
      return "COMPLETED";
    }
    if (primaryStatus === "READYFORREVIEW" || avail[availKey]?.status === "READYFORREVIEW") {
      return options?.forReviewer ? "READYFORREVIEW" : "PENDING";
    }
    if (primaryStatus === "FAILED" || avail[availKey]?.status === "FAILED") return "FAILED";
    if (primaryStatus === "IN_PROGRESS" || primaryStatus === "CONVERTING") return primaryStatus;
    if (legacyFormats.includes(legacyKey)) return "COMPLETED";
    return "PENDING";
  };

  const hasDerivedAudio = approvedAdaptations.some((a) => isReady(a.derivedAssets?.audioStatus));
  const hasDerivedBraille = approvedAdaptations.some((a) => isReady(a.derivedAssets?.brailleStatus));

  return {
    transcript: resolve(item?.transcriptStatus, "transcript", "transcript", hasCanonicalGraph),
    simplified: resolve(
      item?.simplifiedStatus,
      "simplified",
      "simplified",
      options?.forReviewer ? hasReviewableAdaptation : hasApprovedAdaptation
    ),
    audio: resolve(item?.audioStatus, "audio", "audio", hasDerivedAudio),
    high_contrast: resolve(
      item?.highContrastStatus,
      "highContrast",
      "high_contrast",
      isReady(avail.high_contrast?.status)
    ),
    braille: resolve(item?.brailleStatus, "braille", "braille", hasDerivedBraille),
  };
}

export function deriveReadyFormats(
  item: any,
  options?: { forReviewer?: boolean }
): string[] {
  const statuses = deriveFormatStatuses(item, options);
  const formats: string[] = ["original"];
  const keys = ["transcript", "simplified", "audio", "high_contrast", "braille"] as const;
  for (const key of keys) {
    const s = statuses[key];
    if (s === "COMPLETED" || s === "APPROVED" || (options?.forReviewer && s === "READYFORREVIEW")) {
      formats.push(key);
    }
  }
  return formats;
}
