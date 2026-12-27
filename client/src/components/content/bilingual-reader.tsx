import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type AdaptedLessonSection,
  type BilingualDisplayMode,
  type CanonicalLessonGraph,
  type InlineTermNote,
  type LanguageAdaptation,
  type LockedTerm,
  type OfflineStudyBundle,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAccessibility } from "@/lib/accessibility-context";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  loadOfflineBundle,
  removeOfflineBundle,
  saveOfflineBundle,
  useOnlineStatus,
} from "@/lib/offline-store";
import {
  BookOpen,
  Download,
  HardDrive,
  Loader2,
  Play,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";

export interface LessonGraphResponse {
  contentId: string;
  title: string;
  courseOfferingId: string;
  sourceLanguage: SupportedLanguage;
  publishStatus: string;
  estimatedCostUsd: number;
  reviewDurationSec: number | null;
  canonicalGraph: CanonicalLessonGraph;
  languageAdaptations: Record<string, LanguageAdaptation>;
  pendingLanguages: SupportedLanguage[];
}

interface BilingualReaderProps {
  contentId: string;
  title: string;
  lessonData?: LessonGraphResponse | null;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onOpenExamCoach?: () => void;
  onSpeakText?: (text: string, locale: string) => void;
  activeSpeechId?: string | null;
  onStopSpeech?: () => void;
}

function renderFormattedText(
  text: string,
  terms: Array<{ term: string; note: InlineTermNote }>,
  onSelectTerm: (note: InlineTermNote) => void
): ReactNode[] {
  const cleanText = text.replace(/\*\*/g, "");
  if (terms.length === 0) {
    return cleanText.split(/\n{2,}/).map((para, i) => (
      <p key={i} className="leading-[var(--reading-line-height,1.65)]">
        {para}
      </p>
    ));
  }

  // Sort longer terms first so "Sinoatrial (SA) Node" matches before "SA Node"
  const sorted = [...terms].sort((a, b) => b.term.length - a.term.length);
  const escaped = sorted.map((t) => t.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const termLookup = new Map(sorted.map((t) => [t.term.toLowerCase(), t.note]));

  return cleanText.split(/\n{2,}/).map((para, pIdx) => {
    const parts = para.split(regex);
    return (
      <p key={pIdx} className="leading-[var(--reading-line-height,1.65)]">
        {parts.map((part, i) => {
          const matched = termLookup.get(part.toLowerCase());
          if (!matched) return <span key={i}>{part}</span>;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSelectTerm(matched)}
              className="inline rounded-sm bg-secondary px-1 py-0.5 font-medium text-accent-ink underline decoration-primary/50 underline-offset-2 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              data-testid={`term-chip-${pIdx}-${i}`}
            >
              {part}
            </button>
          );
        })}
      </p>
    );
  });
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function BilingualReader({
  contentId,
  title,
  lessonData,
  isLoading,
  isError,
  onRetry,
  onOpenExamCoach,
  onSpeakText,
  activeSpeechId,
  onStopSpeech,
}: BilingualReaderProps) {
  const { user, role } = useAuth();
  const { preferences, updatePreferences } = useAccessibility();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const isReviewer = role === "teacher" || role === "admin";
  const selectedLang: SupportedLanguage = preferences.primaryLanguage || "hi";
  const bilingualMode: BilingualDisplayMode = preferences.bilingualMode || "side_by_side";
  const readingDepth: ReadingDepthMode = preferences.readingDepth || "original";

  const isOnline = useOnlineStatus();
  const [selectedTerm, setSelectedTerm] = useState<InlineTermNote | null>(null);
  const [cachedBundle, setCachedBundle] = useState<{ bundle: OfflineStudyBundle; savedAt: string } | null>(null);
  const [savingOffline, setSavingOffline] = useState(false);
  const [usingOfflineFallback, setUsingOfflineFallback] = useState(false);
  const [activeCaptionId, setActiveCaptionId] = useState<string | null>(null);
  const autoTriedLangsRef = useRef<Set<string>>(new Set());
  const [autoRequestedLangs, setAutoRequestedLangs] = useState<Record<string, boolean>>({});

  // Load any previously saved IndexedDB bundle for offline study
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let found = await loadOfflineBundle(contentId, selectedLang);
      if (!found && (!isOnline || isError)) {
        found = await loadOfflineBundle(contentId);
      }
      if (!cancelled) {
        setCachedBundle(found);
        if ((!isOnline || isError) && found) {
          setUsingOfflineFallback(true);
        } else if (isOnline && lessonData) {
          setUsingOfflineFallback(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contentId, selectedLang, isError, isOnline, lessonData]);

  const adaptMutation = useMutation({
    mutationFn: async (targetLanguage: SupportedLanguage) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/content/${contentId}/adapt`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ targetLanguage, forceRegenerate: false }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Could not prepare adaptation.");
      }
      return res.json();
    },
    onSuccess: (_data, lang) => {
      queryClient.invalidateQueries({ queryKey: ["lesson-graph", contentId] });
      toast({
        title: `${SUPPORTED_LANGUAGES[lang].name} translation ready`,
        description: isReviewer
          ? "Review and approve it in the Conversion Queue before publishing to students."
          : `Showing ${SUPPORTED_LANGUAGES[lang].name} alongside the approved English lecture.`,
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Adaptation failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handleSaveOffline = useCallback(async () => {
    if (savingOffline) return;
    setSavingOffline(true);
    try {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/content/${contentId}/offline-bundle?lang=${selectedLang}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Offline study pack is unavailable right now.");
      }
      const bundle: OfflineStudyBundle = await res.json();
      await saveOfflineBundle(bundle);
      setCachedBundle({ bundle, savedAt: new Date().toISOString() });
      toast({
        title: "Saved for offline study",
        description: `${bundle.approximateSizeKb} KB cached on this device in ${SUPPORTED_LANGUAGES[bundle.language].name}.`,
      });
    } catch (err: any) {
      toast({
        title: "Could not save offline pack",
        description: err.message || "Check connection and retry.",
        variant: "destructive",
      });
    } finally {
      setSavingOffline(false);
    }
  }, [contentId, selectedLang, savingOffline, toast]);

  const handleRemoveOffline = useCallback(async () => {
    try {
      await removeOfflineBundle(contentId, selectedLang);
      setCachedBundle(null);
      setUsingOfflineFallback(false);
      toast({ title: "Offline copy removed", description: "Cleared from this browser's storage." });
    } catch (err: any) {
      toast({ title: "Could not remove copy", description: err.message, variant: "destructive" });
    }
  }, [contentId, selectedLang, toast]);

  const handleDownloadBrf = useCallback(async () => {
    try {
      const token = localStorage.getItem("auth_token");
      let bundle = cachedBundle?.bundle;
      if (!bundle) {
        const res = await fetch(`/api/content/${contentId}/offline-bundle?lang=${selectedLang}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error("Braille export unavailable for this lesson.");
        bundle = (await res.json()) as OfflineStudyBundle;
      }

      const blob = new Blob([bundle.brailleAsciiBrf], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[^a-zA-Z0-9_-]+/g, "-").toLowerCase()}-${selectedLang}.brf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({
        title: "Braille export unavailable",
        description: err.message || "Try again after professor approval.",
        variant: "destructive",
      });
    }
  }, [cachedBundle, contentId, selectedLang, title, toast]);

  // Resolve active graph & sections (live server response or cached offline fallback)
  const graph = usingOfflineFallback
    ? null
    : lessonData?.canonicalGraph || null;

  const activeAdaptation: LanguageAdaptation | null =
    !usingOfflineFallback && lessonData?.languageAdaptations
      ? lessonData.languageAdaptations[selectedLang] || null
      : null;

  // Automatically generate on-demand translation when user switches to Hindi, Marathi, Tamil, or Bengali
  // on a published lesson (or when a teacher/admin views any lesson)
  const canRequestAdaptation =
    isOnline &&
    Boolean(user) &&
    Boolean(lessonData) &&
    !usingOfflineFallback &&
    selectedLang !== "en" &&
    !activeAdaptation &&
    (isReviewer || lessonData?.publishStatus === "published");

  useEffect(() => {
    const requestKey = `${contentId}:${selectedLang}`;
    if (canRequestAdaptation && !adaptMutation.isPending && !autoRequestedLangs[requestKey]) {
      setAutoRequestedLangs((prev) => ({ ...prev, [requestKey]: true }));
      adaptMutation.mutate(selectedLang);
    }
  }, [canRequestAdaptation, contentId, selectedLang, adaptMutation.isPending, autoRequestedLangs]);

  const sections: AdaptedLessonSection[] = useMemo(() => {
    if (usingOfflineFallback && cachedBundle) {
      return cachedBundle.bundle.sections;
    }
    if (activeAdaptation) {
      return activeAdaptation.sections;
    }
    if (graph) {
      return graph.extractedPages.map((p) => ({
        id: `sec-p${p.pageNumber}`,
        pageNumber: p.pageNumber,
        heading: p.heading,
        originalText: p.paragraphs.map((para) => para.text).join("\n\n"),
        bilingualText: p.paragraphs.map((para) => para.text).join("\n\n"),
        simplifiedText: p.paragraphs.map((para) => para.text).join("\n\n"),
        inlineTerms: graph.lockedTerms
          .filter((t) => t.firstPage === p.pageNumber)
          .map((t) => ({
            term: t.term,
            localizedNote: "Exam-critical term from the source lecture",
            definitionEn: t.definitionEn,
            pronunciationGuide: t.pronunciationGuide,
          })),
        diagramNarrations: p.diagrams.map((d) => ({
          diagramId: d.id,
          pageNumber: d.pageNumber,
          title: d.title,
          spokenDescription: d.spatialAudioScript,
          stepsLocalized: d.steps,
        })),
      }));
    }
    return [];
  }, [usingOfflineFallback, cachedBundle, activeAdaptation, graph]);

  const lockedTerms: LockedTerm[] = usingOfflineFallback
    ? cachedBundle?.bundle.lockedTerms || []
    : graph?.lockedTerms || [];

  const captions = usingOfflineFallback
    ? cachedBundle?.bundle.captions || []
    : graph?.captions || [];

  const hasSelectedAdaptation = Boolean(activeAdaptation) || (usingOfflineFallback && Boolean(cachedBundle));
  const isStubSource =
    graph?.extractionMethod === "stub" ||
    Boolean(activeAdaptation?.provider?.startsWith("stub"));

  const isPendingReview = lessonData?.pendingLanguages?.includes(selectedLang);

  // Automatically trigger live translation when switching to an uncached language on a published lesson
  useEffect(() => {
    if (
      !isOnline ||
      !lessonData ||
      isLoading ||
      selectedLang === "en" ||
      hasSelectedAdaptation ||
      adaptMutation.isPending
    ) {
      return;
    }
    const canAdapt = isReviewer || lessonData.publishStatus === "published";
    const attemptKey = `${contentId}:${selectedLang}`;
    if (!canAdapt || autoTriedLangsRef.current.has(attemptKey)) return;
    autoTriedLangsRef.current.add(attemptKey);
    adaptMutation.mutate(selectedLang);
  }, [contentId, hasSelectedAdaptation, isLoading, isOnline, isReviewer, lessonData, selectedLang, adaptMutation]);

  if (isLoading && !cachedBundle) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 flex items-center gap-3 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
        <span className="text-sm">Loading structured lesson...</span>
      </div>
    );
  }

  if (isError && !cachedBundle) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-destructive/40 bg-red-50 dark:bg-red-950/30 p-6 space-y-3"
      >
        <p className="text-sm font-medium text-destructive">Could not load lesson structure</p>
        <p className="text-xs text-muted-foreground">
          Check your connection or retry. If you cached this chapter earlier, it appears here automatically.
        </p>
        <Button size="sm" variant="outline" className="rounded-full" onClick={onRetry}>
          Retry Lesson
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="bilingual-reader">
      {/* Control Toolbar */}
      <section
        aria-label="Lesson language and reading controls"
        className="rounded-2xl border border-border bg-card p-5 space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
            <div className="space-y-1.5">
              <label htmlFor="reader-lang" className="block text-xs font-medium text-muted-foreground">
                Study Language
              </label>
              <Select
                value={selectedLang}
                onValueChange={(v) => {
                  updatePreferences({ primaryLanguage: v as SupportedLanguage });
                  setUsingOfflineFallback(false);
                }}
              >
                <SelectTrigger id="reader-lang" className="h-10" data-testid="select-reader-language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LANGUAGE_CODES.map((code) => {
                    const meta = SUPPORTED_LANGUAGES[code];
                    const ready = Boolean(lessonData?.languageAdaptations?.[code]);
                    return (
                      <SelectItem key={code} value={code}>
                        {meta.name} ({meta.nativeName}){ready ? " — Ready" : ""}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reader-layout" className="block text-xs font-medium text-muted-foreground">
                View Layout
              </label>
              <Select
                value={bilingualMode}
                onValueChange={(v) => updatePreferences({ bilingualMode: v as BilingualDisplayMode })}
              >
                <SelectTrigger id="reader-layout" className="h-10" data-testid="select-reader-layout">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="side_by_side">
                    Side by side ({selectedLang === "en" ? "Original + Simplified" : `English + ${SUPPORTED_LANGUAGES[selectedLang].name}`})
                  </SelectItem>
                  <SelectItem value="single">Pure {SUPPORTED_LANGUAGES[selectedLang].name} only</SelectItem>
                  <SelectItem value="inline_terms">{SUPPORTED_LANGUAGES[selectedLang].name} + Exam Terms (Bilingual Bridge)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reader-depth" className="block text-xs font-medium text-muted-foreground">
                Reading Depth ({SUPPORTED_LANGUAGES[selectedLang].name})
              </label>
              <Select
                value={readingDepth}
                onValueChange={(v) => updatePreferences({ readingDepth: v as ReadingDepthMode })}
              >
                <SelectTrigger id="reader-depth" className="h-10" data-testid="select-reader-depth">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="original">Standard text</SelectItem>
                  <SelectItem value="simplified">
                    Simplified notes ({SUPPORTED_LANGUAGES[selectedLang].name})
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={cachedBundle ? "secondary" : "outline"}
              size="sm"
              className="rounded-full min-h-10 px-4 gap-1.5 text-xs"
              onClick={handleSaveOffline}
              disabled={savingOffline}
              data-testid="button-save-offline"
            >
              {savingOffline ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {cachedBundle
                ? `Cached (${cachedBundle.bundle.approximateSizeKb} KB)`
                : "Save Offline"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full min-h-10 px-4 gap-1.5 text-xs"
              onClick={handleDownloadBrf}
              data-testid="button-download-brf"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Braille .brf
            </Button>

            {onOpenExamCoach && (
              <Button
                type="button"
                size="sm"
                className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground min-h-10 px-4 gap-1.5 text-xs"
                onClick={onOpenExamCoach}
                data-testid="button-open-exam-coach"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Practice Recall
              </Button>
            )}
          </div>
        </div>

        {/* Status line */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/60 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            {usingOfflineFallback && (
              <Badge variant="outline" className="font-mono text-xs border-primary text-accent-ink">
                Offline copy
              </Badge>
            )}
            {activeAdaptation && (
              <Badge
                variant="outline"
                className={`font-mono text-xs ${
                  activeAdaptation.status === "APPROVED"
                    ? "bg-secondary text-accent-ink border-border"
                    : "bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200"
                }`}
              >
                {activeAdaptation.status === "APPROVED" ? "Faculty approved" : "Draft awaiting review"}
              </Badge>
            )}
            {isStubSource && (
              <span className="font-mono text-xs text-muted-foreground">
                Sample lesson pipeline (plug live Indic model in aiRouter)
              </span>
            )}
            {graph && !isStubSource && (
              <span className="font-mono text-xs">
                {graph.pageCount} pages · {graph.wordCount} words · {lockedTerms.length} locked terms
              </span>
            )}
          </div>

          {cachedBundle && (
            <button
              type="button"
              onClick={handleRemoveOffline}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
              aria-label="Remove cached offline copy"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove cache
            </button>
          )}
        </div>
      </section>

      {/* On-demand Translation Status / Action Banner */}
      {!hasSelectedAdaptation && selectedLang !== "en" && (
        <div
          role="status"
          className="rounded-2xl border border-border bg-secondary/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground flex items-center gap-2">
              {adaptMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" aria-hidden="true" />
              )}
              {adaptMutation.isPending
                ? `Translating this chapter into ${SUPPORTED_LANGUAGES[selectedLang].name} (${SUPPORTED_LANGUAGES[selectedLang].nativeName})...`
                : isPendingReview
                  ? `${SUPPORTED_LANGUAGES[selectedLang].name} version is awaiting professor approval.`
                  : `${SUPPORTED_LANGUAGES[selectedLang].name} adaptation is not cached yet.`}
            </p>
            <p className="text-xs text-muted-foreground">
              {adaptMutation.isPending
                ? "Generating proper regional script while keeping exam-critical English terms paired."
                : "Click below to generate a live translation from the source chapter."}
            </p>
          </div>
          {(isReviewer || lessonData?.publishStatus === "published") && user && (
            <Button
              size="sm"
              className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground shrink-0 min-h-10 px-4"
              onClick={() => adaptMutation.mutate(selectedLang)}
              disabled={adaptMutation.isPending}
              data-testid="button-generate-adaptation"
            >
              {adaptMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" aria-hidden="true" />
                  Translating...
                </>
              ) : (
                `Translate to ${SUPPORTED_LANGUAGES[selectedLang].name}`
              )}
            </Button>
          )}
        </div>
      )}

      {/* Selected Term Popover Drawer (touch + keyboard friendly) */}
      {selectedTerm && (
        <div
          role="region"
          aria-label={`Exam term definition for ${selectedTerm.term}`}
          className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-5 flex items-start justify-between gap-4"
          data-testid="term-definition-panel"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h3 className="font-serif text-lg font-normal">{selectedTerm.term}</h3>
              {selectedTerm.pronunciationGuide && (
                <span className="font-mono text-xs text-surface-inverse-accent">
                  /{selectedTerm.pronunciationGuide}/
                </span>
              )}
            </div>
            <p className="text-sm text-surface-inverse-foreground">{selectedTerm.definitionEn}</p>
            {selectedTerm.localizedNote && (
              <p className="text-xs text-surface-inverse-muted">{selectedTerm.localizedNote}</p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setSelectedTerm(null)}
            className="h-11 w-11 shrink-0 rounded-full text-surface-inverse-foreground hover:bg-white/10"
            aria-label="Close term definition"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      {/* Page-linked Modular Lesson Sections */}
      <div className="space-y-6">
        {sections.map((section) => {
          const pureRegionalText = section.nativeText || section.bilingualText;
          const adaptedDisplay =
            readingDepth === "simplified"
              ? section.simplifiedText
              : bilingualMode === "single"
                ? pureRegionalText
                : section.bilingualText;
          const sideBySideRightText =
            readingDepth === "simplified"
              ? section.simplifiedText
              : selectedLang === "en"
                ? section.simplifiedText
                : pureRegionalText;
          const termsForSection = (
            section.inlineTerms.length > 0
              ? section.inlineTerms
              : lockedTerms.map((t) => ({
                  term: t.term,
                  localizedNote: "Keep this English term in exam answers",
                  definitionEn: t.definitionEn,
                  pronunciationGuide: t.pronunciationGuide,
                }))
          ).map((note) => ({ term: note.term, note }));

          const speechKey = `sec-${section.id}`;
          const isSpeakingThis = activeSpeechId === speechKey;

          return (
            <article
              key={section.id}
              aria-labelledby={`heading-${section.id}`}
              className="rounded-2xl border border-border bg-card overflow-hidden"
            >
              <header className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-secondary/40 border-b border-border/60">
                <div className="space-y-0.5">
                  <span className="font-mono text-xs text-accent-ink">Page {section.pageNumber}</span>
                  <h2
                    id={`heading-${section.id}`}
                    className="font-serif text-xl font-normal text-foreground"
                  >
                    {section.heading || `Section ${section.pageNumber}`}
                  </h2>
                </div>
                {onSpeakText && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full min-h-10 px-3.5 gap-1.5 text-xs bg-card"
                    onClick={() =>
                      isSpeakingThis
                        ? onStopSpeech?.()
                        : onSpeakText(
                            adaptedDisplay.replace(/\*\*/g, ""),
                            hasSelectedAdaptation
                              ? SUPPORTED_LANGUAGES[selectedLang].speechLocale
                              : "en-IN"
                          )
                    }
                    aria-pressed={isSpeakingThis}
                  >
                    {isSpeakingThis ? (
                      <>
                        <Square className="h-3.5 w-3.5" aria-hidden="true" /> Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> Read Section
                      </>
                    )}
                  </Button>
                )}
              </header>

              <div className="p-6 space-y-6">
                {/* Text presentation honoring layout choice */}
                {bilingualMode === "side_by_side" ? (
                  <div
                    className="grid grid-cols-1 md:grid-cols-2 gap-6 md:divide-x md:divide-border/60"
                    data-testid={`side-by-side-${section.id}`}
                  >
                    <div className="space-y-2.5 reading-prose text-sm text-foreground">
                      <p className="font-mono text-xs text-muted-foreground">
                        English source (Page {section.pageNumber})
                      </p>
                      <div className="space-y-3">
                        {renderFormattedText(section.originalText, termsForSection, setSelectedTerm)}
                      </div>
                    </div>
                    <div className="space-y-2.5 reading-prose text-sm text-foreground md:pl-6 border-t border-border/60 pt-5 md:border-t-0 md:pt-0">
                      <p className="font-mono text-xs text-accent-ink">
                        {selectedLang === "en"
                          ? "English · Simplified notes"
                          : `${SUPPORTED_LANGUAGES[selectedLang].name} (${SUPPORTED_LANGUAGES[selectedLang].nativeName}) · ${
                              readingDepth === "simplified" ? "Simplified notes" : "Pure regional translation"
                            }`}
                      </p>
                      {selectedLang === "en" || hasSelectedAdaptation ? (
                        <div className="space-y-3" data-testid={`translated-pane-${section.id}`}>
                          {renderFormattedText(sideBySideRightText, termsForSection, setSelectedTerm)}
                        </div>
                      ) : adaptMutation.isPending ? (
                        <div className="rounded-xl bg-secondary/40 p-4 flex items-center gap-2.5 text-xs text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" aria-hidden="true" />
                          <span>
                            Translating Page {section.pageNumber} into {SUPPORTED_LANGUAGES[selectedLang].name}...
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-secondary/40 p-4 space-y-2.5 text-xs text-muted-foreground">
                          <p>
                            {SUPPORTED_LANGUAGES[selectedLang].name} translation is not ready yet for this lesson.
                          </p>
                          {(isReviewer || lessonData?.publishStatus === "published") && user && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="rounded-full text-xs h-8"
                              onClick={() => adaptMutation.mutate(selectedLang)}
                            >
                              Translate to {SUPPORTED_LANGUAGES[selectedLang].name}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div
                      className="reading-prose text-base text-foreground max-w-[68ch] space-y-3"
                      data-testid={`single-pane-${section.id}`}
                    >
                      {renderFormattedText(
                        selectedLang === "en" && readingDepth === "original"
                          ? section.originalText
                          : adaptedDisplay,
                        termsForSection,
                        setSelectedTerm
                      )}
                    </div>
                    {bilingualMode === "single" && termsForSection.length > 0 && (
                      <div className="pt-3 border-t border-border/60 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          Exam terms (tap for English):
                        </span>
                        {termsForSection.map((t) => (
                          <button
                            key={t.term}
                            type="button"
                            onClick={() => setSelectedTerm(t.note)}
                            className="rounded-md bg-secondary px-2 py-1 text-xs font-mono text-accent-ink hover:bg-accent"
                          >
                            {t.term}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Diagram Walkthroughs + Spatial Audio Script */}
                {section.diagramNarrations.length > 0 && (
                  <div className="pt-5 border-t border-border/60 space-y-4">
                    {section.diagramNarrations.map((diag) => {
                      const diagSpeechId = `diag-${diag.diagramId}`;
                      const speakingDiag = activeSpeechId === diagSpeechId;
                      return (
                        <div
                          key={diag.diagramId}
                          className="rounded-xl bg-secondary/50 p-5 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-mono text-xs text-accent-ink">Diagram walkthrough</p>
                              <h3 className="font-serif text-lg font-normal text-foreground mt-0.5">
                                {diag.title}
                              </h3>
                            </div>
                            {onSpeakText && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-full min-h-9 px-3.5 text-xs bg-card gap-1.5"
                                onClick={() =>
                                  speakingDiag
                                    ? onStopSpeech?.()
                                    : onSpeakText(diag.spokenDescription, "en-IN")
                                }
                              >
                                {speakingDiag ? (
                                  <>
                                    <Square className="h-3 w-3" aria-hidden="true" /> Stop
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3" aria-hidden="true" /> Audio Walkthrough
                                  </>
                                )}
                              </Button>
                            )}
                          </div>
                          <p className="text-sm text-foreground">{diag.spokenDescription}</p>
                          {diag.stepsLocalized.length > 0 && (
                            <ol className="list-decimal list-inside space-y-1.5 text-sm text-muted-foreground pt-1">
                              {diag.stepsLocalized.map((step, sIdx) => (
                                <li key={sIdx}>{step}</li>
                              ))}
                            </ol>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Synchronized Lecture Captions */}
      {(captions.length > 0 || preferences.captionsEnabled) && (
        <section
          aria-labelledby="captions-heading"
          className="rounded-2xl border border-border bg-card p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="captions-heading" className="font-serif text-xl font-normal text-foreground">
                Lecture Captions
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Timestamped speaker notes linked to this lesson
              </p>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {captions.length} cue{captions.length === 1 ? "" : "s"}
            </span>
          </div>
          {captions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No recorded audio or video cues were attached to this text lesson yet.
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {captions.map((cue) => {
                const isActive = activeCaptionId === cue.id;
                return (
                  <li key={cue.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCaptionId(cue.id);
                        onSpeakText?.(cue.text, "en-IN");
                      }}
                      className={`w-full py-3 px-2 text-left flex items-start gap-4 rounded-lg transition-colors ${
                        isActive ? "bg-accent" : "hover:bg-secondary/50"
                      }`}
                    >
                      <span className="font-mono text-xs text-accent-ink shrink-0 pt-0.5 tabular-nums">
                        {formatSec(cue.startSec)} – {formatSec(cue.endSec)}
                      </span>
                      <span className="text-sm text-foreground">
                        {cue.speaker && (
                          <strong className="font-medium mr-1.5">{cue.speaker}:</strong>
                        )}
                        {cue.text}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
