import { useAccessibility } from "@/lib/accessibility-context";
import { fetchWithAuth } from "@/lib/queryClient";
import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { TTSAudioPlayer } from "@/components/content/TTSAudioPlayer";
import { BilingualReader, type LessonGraphResponse } from "@/components/content/bilingual-reader";
import { ExamCoachPanel } from "@/components/content/exam-coach-panel";
import { loadOfflineBundle, useOnlineStatus } from "@/lib/offline-store";
import {
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type OfflineStudyBundle,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Loader2,
  Music,
  Download,
  Pause,
  Play,
  Volume2,
  Type,
  Contrast,
  Maximize,
  BookOpen,
  Languages,
} from "lucide-react";

const FORMAT_LABELS: Record<string, string> = {
  bilingual: "Bilingual Study",
  coach: "Exam Coach",
  original: "Original",
  audio: "Audio",
  captions: "Captions",
  transcript: "Transcript",
  simplified: "Simplified Text",
  high_contrast: "High Contrast",
  highContrast: "High Contrast",
  braille: "Braille",
};

const FORMAT_COLUMN_MAP: Record<string, { pathKey: string; statusKey: string }> = {
  transcript: { pathKey: "transcriptPath", statusKey: "transcriptStatus" },
  simplified: { pathKey: "simplifiedPath", statusKey: "simplifiedStatus" },
  audio: { pathKey: "audioPath", statusKey: "audioStatus" },
  highContrast: { pathKey: "highContrastPath", statusKey: "highContrastStatus" },
  high_contrast: { pathKey: "highContrastPath", statusKey: "highContrastStatus" },
  braille: { pathKey: "braillePath", statusKey: "brailleStatus" },
};

export default function ContentViewer() {
  const { id } = useParams<{ id: string }>();
  const { user, role } = useAuth();
  const [selectedFormat, setSelectedFormat] = useState<string>("bilingual");
  const [isFormatSwitching, setIsFormatSwitching] = useState(false);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeSpeechId, setActiveSpeechId] = useState<string | null>(null);
  const { preferences, updatePreferences } = useAccessibility();
  const fontSize = [preferences.fontSize];
  const setFontSize = (value: number[]) => updatePreferences({ fontSize: value[0] });
  const [focusMode, setFocusMode] = useState(false);
  const [progress, setProgress] = useState(0);

  // Blob content state for legacy file formats
  const [blobContent, setBlobContent] = useState<string>("");
  const [blobLoading, setBlobLoading] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [audioScript, setAudioScript] = useState<string | null>(null);
  const [offlinePack, setOfflinePack] = useState<{ bundle: OfflineStudyBundle; savedAt: string } | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    loadOfflineBundle(id).then((found) => {
      if (!cancelled) setOfflinePack(found);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const { data: ciData, isLoading, isError } = useQuery({
    queryKey: ["content-item", id],
    queryFn: () => fetchWithAuth(`/api/content/${id}`),
    enabled: !!user && !!id && isOnline,
    retry: isOnline ? 1 : false,
    refetchInterval: (query) => {
      if (!isOnline) return false;
      const item = query.state.data as any;
      if (!item) return false;
      const pendingKeys = [
        "transcriptStatus",
        "simplifiedStatus",
        "audioStatus",
        "highContrastStatus",
        "brailleStatus",
      ];
      const hasPending = pendingKeys.some(
        (k) => item[k] === "PENDING" || item[k] === "PROCESSING"
      );
      return hasPending ? 4000 : false;
    },
  });

  const ci: any =
    ciData ||
    ((!isOnline || isError) && offlinePack
      ? {
          id,
          title: offlinePack.bundle.title,
          courseOfferingId: null,
          availableFormats: {},
          publishStatus: "published",
        }
      : null);

  const {
    data: lessonData,
    isLoading: lessonLoading,
    isError: lessonError,
    refetch: refetchLesson,
  } = useQuery<LessonGraphResponse>({
    queryKey: ["lesson-graph", id],
    queryFn: () => fetchWithAuth(`/api/content/${id}/lesson-graph`),
    enabled: !!user && !!id && isOnline,
    retry: isOnline ? 1 : false,
  });

  const stopSpeech = useCallback(() => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    utteranceRef.current = null;
    setPlaying(false);
    setActiveSpeechId(null);
  }, []);

  const speakText = useCallback(
    (text: string, locale = "en-IN", speechId?: string) => {
      if (!("speechSynthesis" in window)) return;
      stopSpeech();
      const cleanText = text.replace(/AUDIO_SCRIPT[\s\S]*?─+\n\n/, "").replace(/\*\*/g, "");
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = locale;
      utterance.rate = preferences.ttsSpeed;
      utterance.onend = () => {
        setPlaying(false);
        setActiveSpeechId(null);
      };
      utterance.onerror = () => {
        setPlaying(false);
        setActiveSpeechId(null);
      };
      utteranceRef.current = utterance;
      setPlaying(true);
      setActiveSpeechId(speechId || "footer");
      window.speechSynthesis.speak(utterance);
    },
    [preferences.ttsSpeed, stopSpeech]
  );

  // Stop speech cleanly whenever voice input triggers push-to-talk
  useEffect(() => {
    const onGlobalPause = () => stopSpeech();
    const onVoiceCommand = (e: any) => {
      const { action, format } = e.detail || {};
      if (action === "FORMAT" && format) {
        setSelectedFormat(format);
      } else if (action === "PAUSE") {
        stopSpeech();
      } else if (action === "PLAY" && !playing) {
        const textToRead =
          blobContent ||
          lessonData?.canonicalGraph?.extractedPages?.[0]?.rawText ||
          ci?.title ||
          "";
        if (textToRead) speakText(textToRead, "en-IN", "voice");
      }
    };
    window.addEventListener("accessed-audio-pause", onGlobalPause);
    window.addEventListener("voice-command-viewer", onVoiceCommand);
    return () => {
      window.removeEventListener("accessed-audio-pause", onGlobalPause);
      window.removeEventListener("voice-command-viewer", onVoiceCommand);
    };
  }, [blobContent, ci?.title, lessonData, playing, speakText, stopSpeech]);

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  const isFormatReady = (f: string) => {
    if (f === "original" || f === "bilingual" || f === "coach") return true;
    const col = FORMAT_COLUMN_MAP[f];
    if (col) {
      const status = (ci as any)?.[col.statusKey];
      return status === "COMPLETED" || status === "APPROVED" || status === "READYFORREVIEW";
    }
    const legacy = (ci?.availableFormats as any)?.[f];
    return (
      legacy &&
      (legacy.status === "COMPLETED" ||
        legacy.status === "APPROVED" ||
        legacy.status === "READYFORREVIEW")
    );
  };

  const isFormatFailed = (f: string) => {
    if (f === "original" || f === "bilingual" || f === "coach") return false;
    const col = FORMAT_COLUMN_MAP[f];
    if (col) return (ci as any)?.[col.statusKey] === "FAILED";
    return (ci?.availableFormats as any)?.[f]?.status === "FAILED";
  };

  const downloadAllFormats = async () => {
    setIsDownloadingAll(true);
    try {
      const readyFormats = Object.keys(FORMAT_COLUMN_MAP).filter((f) => isFormatReady(f));
      const allFormats = ["original", ...readyFormats];
      const FORMAT_EXTENSIONS: Record<string, string> = {
        original: "",
        transcript: ".txt",
        simplified: ".txt",
        audio: ".txt",
        highContrast: ".pdf",
        high_contrast: ".pdf",
        braille: ".brf",
      };

      for (const format of allFormats) {
        try {
          const token = localStorage.getItem("auth_token");
          const langSuffix =
            format === "simplified" ? `&lang=${encodeURIComponent(preferences.primaryLanguage)}` : "";
          const res = await fetch(`/api/content/${id}/format-url?format=${format}${langSuffix}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = await res.json();
          if (!data.url) continue;

          const fileRes = await fetch(data.url, {
            headers: data.source === "local" ? { Authorization: `Bearer ${token}` } : {},
          });
          if (!fileRes.ok) continue;

          const rawBlob = await fileRes.blob();
          const blobUrl = URL.createObjectURL(rawBlob);
          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = `${ci?.title ?? "document"}-${format}${FORMAT_EXTENSIONS[format] ?? ""}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(blobUrl);
          await new Promise((r) => setTimeout(r, 400));
        } catch (err) {
          console.error(`[DownloadAll] Failed for format ${format}:`, err);
        }
      }
    } finally {
      setIsDownloadingAll(false);
    }
  };

  // Saved reading progress
  useEffect(() => {
    if (!id) return;
    fetch(`/api/content/${id}/progress`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("auth_token")}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (typeof data.progressPercent === "number") setProgress(data.progressPercent);
      })
      .catch(() => setProgress(0));
  }, [id]);

  // Real-time scroll progress
  useEffect(() => {
    if (!id) return;
    const mainEl = document.getElementById("main-content");
    if (!mainEl) return;
    const handleScroll = () => {
      const maxScroll = mainEl.scrollHeight - mainEl.clientHeight;
      const pct = maxScroll > 0 ? Math.round((mainEl.scrollTop / maxScroll) * 100) : 0;
      setProgress(Math.min(100, Math.max(0, pct || 0)));
    };
    mainEl.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => mainEl.removeEventListener("scroll", handleScroll);
  }, [id, isLoading, selectedFormat]);

  // Periodic sync
  useEffect(() => {
    if (!id || !isOnline) return;
    const interval = setInterval(() => {
      if (!navigator.onLine) return;
      fetch(`/api/content/${id}/progress`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("auth_token")}`,
        },
        body: JSON.stringify({ progressPercent: progress }),
      }).catch(() => {});
    }, 30000);
    return () => clearInterval(interval);
  }, [id, progress, isOnline]);

  // Fetch file bytes only for legacy converted formats (abortable on rapid tab switch)
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const loadFormatContent = async (format: string) => {
      setFormatError(null);
      setBlobContent("");
      setPdfUrl(null);
      setAudioScript(null);
      setBlobLoading(true);

      const getCachedAudioScript = () => {
        const fromGraph = lessonData?.canonicalGraph?.extractedPages
          ?.map((p) => p.rawText)
          .join("\n\n");
        if (fromGraph) return fromGraph;
        const fromOffline = offlinePack?.bundle?.sections
          ?.map((s) => s.bilingualText || s.originalText)
          .filter(Boolean)
          .join("\n\n");
        return fromOffline || null;
      };

      if (format === "audio") {
        if (!isOnline) {
          const cachedScript = getCachedAudioScript();
          if (cachedScript) {
            setAudioScript(cachedScript);
          } else {
            setFormatError("Save this chapter offline first to listen without internet.");
          }
          setBlobLoading(false);
          return;
        }
        try {
          const token = localStorage.getItem("auth_token");
          const tRes = await fetch(`/api/content/${id}/format-url?format=transcript`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          const tData = await tRes.json();
          if (cancelled) return;
          if (tRes.ok && tData.url) {
            const scriptRes = await fetch(tData.url, {
              headers: tData.source === "local" ? { Authorization: `Bearer ${token}` } : {},
              signal: controller.signal,
            });
            if (cancelled) return;
            if (scriptRes.ok) {
              setAudioScript(await scriptRes.text());
              return;
            }
          }
          const fallbackScript = getCachedAudioScript();
          if (fallbackScript) {
            setAudioScript(fallbackScript);
          } else {
            setFormatError("Transcript not available yet for audio playback.");
          }
        } catch (err: any) {
          if (cancelled || err?.name === "AbortError") return;
          const fallbackScript = getCachedAudioScript();
          if (fallbackScript) {
            setAudioScript(fallbackScript);
          } else {
            setFormatError("Network error loading audio script. Try again.");
          }
        } finally {
          if (!cancelled) setBlobLoading(false);
        }
        return;
      }

      try {
        const token = localStorage.getItem("auth_token");
        const langQuery =
          format === "simplified" ? `&lang=${encodeURIComponent(preferences.primaryLanguage)}` : "";
        const res = await fetch(`/api/content/${id}/format-url?format=${format}${langQuery}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || data.error) {
          setFormatError(data.error || "This format is not yet available.");
          return;
        }
        const contentRes = await fetch(data.url, {
          headers: data.source === "local" ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        if (cancelled) return;
        if (!contentRes.ok) {
          setFormatError(`Could not load ${format} format (status ${contentRes.status}).`);
          return;
        }
        if (format === "highContrast" || format === "high_contrast") {
          if (data.source === "local") {
            const blob = await contentRes.blob();
            if (!cancelled) setPdfUrl(URL.createObjectURL(blob));
          } else {
            setPdfUrl(data.url);
          }
        } else {
          const text = await contentRes.text();
          if (!cancelled) setBlobContent(text);
        }
      } catch (err: any) {
        if (cancelled || err?.name === "AbortError") return;
        setFormatError("Network error loading this format. Try again.");
      } finally {
        if (!cancelled) setBlobLoading(false);
      }
    };

    if (
      !ci ||
      !selectedFormat ||
      selectedFormat === "original" ||
      selectedFormat === "bilingual" ||
      selectedFormat === "coach"
    ) {
      setBlobContent("");
      setPdfUrl(null);
      setAudioScript(null);
      setFormatError(null);
      setBlobLoading(false);
      return;
    }

    const col = FORMAT_COLUMN_MAP[selectedFormat];
    const status = col
      ? (ci as any)[col.statusKey]
      : (ci.availableFormats as any)?.[selectedFormat]?.status;

    if (
      selectedFormat !== "audio" &&
      status !== "COMPLETED" &&
      status !== "APPROVED" &&
      status !== "READYFORREVIEW"
    ) {
      setBlobContent("");
      setPdfUrl(null);
      setAudioScript(null);
      setBlobLoading(false);
      return;
    }

    if (
      selectedFormat === "simplified" &&
      preferences.primaryLanguage !== "en" &&
      lessonData?.languageAdaptations?.[preferences.primaryLanguage]?.sections?.length
    ) {
      const adapt = lessonData.languageAdaptations[preferences.primaryLanguage];
      const body = adapt.sections
        .map((s) => `${s.heading ? `${s.heading}\n` : ""}${s.simplifiedText || s.bilingualText || s.originalText}`)
        .filter(Boolean)
        .join("\n\n");
      const header = `${ci.title} — Simplified Notes (${SUPPORTED_LANGUAGES[preferences.primaryLanguage].name})\n\n`;
      setBlobContent(body.startsWith(ci.title) ? body : `${header}${body}`);
      setFormatError(null);
      setBlobLoading(false);
      return;
    }

    loadFormatContent(selectedFormat);

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    ci,
    selectedFormat,
    id,
    lessonData?.canonicalGraph,
    lessonData?.languageAdaptations,
    offlinePack,
    isOnline,
    preferences.primaryLanguage,
  ]);

  if (isLoading && isOnline && !offlinePack) {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center gap-2 border-b bg-card px-4 py-3">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">Loading lesson...</span>
        </div>
      </div>
    );
  }

  if ((isError || !isOnline) && !ci) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3 p-8 text-center">
        <h2 className="font-serif text-xl font-normal text-foreground">
          {!isOnline ? "This chapter is not saved offline" : "Could not load this content"}
        </h2>
        <p className="text-sm text-muted-foreground max-w-sm">
          {!isOnline
            ? "Return to My Courses to open a chapter you previously saved for offline study, or reconnect to load this lesson."
            : "There was a problem fetching this document. Check your connection and try again."}
        </p>
        <div className="flex items-center gap-2">
          <Link href="/student/courses">
            <Button variant="outline" className="rounded-full">
              Back to Courses
            </Button>
          </Link>
          <Button
            onClick={() => window.location.reload()}
            className="rounded-full bg-primary text-primary-foreground"
          >
            Try Again
          </Button>
        </div>
      </div>
    );
  }

  if (!ci) {
    return <div className="p-8 text-center text-muted-foreground">Content not found</div>;
  }

  const backHref =
    role === "teacher" || role === "admin"
      ? ci.courseOfferingId
        ? `/teacher/courses/${ci.courseOfferingId}`
        : "/teacher/dashboard"
      : ci.courseOfferingId
        ? `/student/courses/${ci.courseOfferingId}`
        : "/student/courses";

  const knownFormats = ["transcript", "simplified", "audio", "highContrast", "braille"];
  const allFormatKeys = ["original", ...knownFormats];
  const formatKeys = allFormatKeys.filter((f, i) => allFormatKeys.indexOf(f) === i);
  const isPrimaryMode = selectedFormat === "bilingual" || selectedFormat === "coach";

  const handleFormatSwitch = (nextFormat: string) => {
    setFormatError(null);
    setSelectedFormat(nextFormat);
  };

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Sticky Reader Header */}
      <header
        className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-2.5 sticky top-0 z-10"
        aria-hidden={focusMode || undefined}
        style={focusMode ? { display: "none" } : undefined}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Link href={backHref}>
            <Button variant="ghost" size="sm" className="gap-1.5 rounded-full min-h-10" data-testid="button-back">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </Button>
          </Link>
          <span className="text-sm font-medium text-foreground truncate max-w-[320px] hidden sm:inline">
            {ci.title}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Primary workspace switch pills */}
          <div className="flex items-center gap-1 rounded-full bg-secondary p-1" role="tablist" aria-label="Study mode">
            <button
              type="button"
              role="tab"
              aria-selected={selectedFormat === "bilingual"}
              onClick={() => handleFormatSwitch("bilingual")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors ${
                selectedFormat === "bilingual"
                  ? "bg-card text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              data-testid="tab-bilingual-study"
            >
              <Languages className="h-3.5 w-3.5" aria-hidden="true" />
              Bilingual Study
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedFormat === "coach"}
              onClick={() => handleFormatSwitch("coach")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors ${
                selectedFormat === "coach"
                  ? "bg-card text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              data-testid="tab-exam-coach"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Exam Coach
            </button>
          </div>

          <Select
            value={isPrimaryMode ? "" : selectedFormat}
            onValueChange={handleFormatSwitch}
          >
            <SelectTrigger
              className="w-[168px] h-10 text-xs rounded-full"
              data-testid="select-format"
              aria-label="More file formats"
            >
              <SelectValue placeholder="More formats" />
            </SelectTrigger>
            <SelectContent>
              {formatKeys.map((f) => (
                <SelectItem key={f} value={f} disabled={!isFormatReady(f)}>
                  {FORMAT_LABELS[f] || f}
                  {isFormatFailed(f) && " (unavailable)"}
                  {!isFormatReady(f) && !isFormatFailed(f) && " (processing)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>

      <main id="main-content" className="flex-1 overflow-auto">
        <div className="relative w-full">
          {isFormatSwitching && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
              <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
            </div>
          )}

          <div className="mx-auto max-w-[1320px] px-5 py-6 sm:px-8 sm:py-8 space-y-6">
            <div role="status" aria-live="polite" className="sr-only">
              {FORMAT_LABELS[selectedFormat] || selectedFormat} view loaded.
            </div>

            <div className="space-y-1">
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                {ci.title}
              </h1>
              {ci.description && (
                <p className="text-sm text-muted-foreground max-w-[65ch]">{ci.description}</p>
              )}
            </div>

            {formatError && (
              <div
                role="alert"
                className="rounded-2xl border border-destructive/40 bg-red-50 dark:bg-red-950/30 p-5 text-center space-y-1"
              >
                <p className="text-sm font-medium text-destructive">Format unavailable</p>
                <p className="text-xs text-muted-foreground">{formatError}</p>
              </div>
            )}

            {/* ── MODULAR BILINGUAL STUDY VIEW ────────────────────────────── */}
            {selectedFormat === "bilingual" && (
              <BilingualReader
                contentId={ci.id}
                title={ci.title}
                lessonData={lessonData}
                isLoading={lessonLoading}
                isError={lessonError}
                onRetry={() => refetchLesson()}
                onOpenExamCoach={() => handleFormatSwitch("coach")}
                onSpeakText={(txt, locale) => speakText(txt, locale, "reader-section")}
                activeSpeechId={activeSpeechId}
                onStopSpeech={stopSpeech}
              />
            )}

            {/* ── ACTIVE-RECALL BILINGUAL EXAM COACH ──────────────────────── */}
            {selectedFormat === "coach" && (
              <ExamCoachPanel contentId={ci.id} onPauseAudio={stopSpeech} />
            )}

            {/* ── LEGACY & FILE FORMATS WITH SIDEBAR ──────────────────────── */}
            {selectedFormat !== "bilingual" && selectedFormat !== "coach" && (
              <div className={`grid gap-6 ${focusMode ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-12"}`}>
                <div className={`space-y-4 ${focusMode ? "" : "lg:col-span-8"}`}>
                  {selectedFormat === "audio" && (
                    <Card className="rounded-2xl border-border">
                      <CardContent className="p-6 flex flex-col justify-center items-center min-h-[38vh]">
                        {!audioScript ? (
                          <div className="flex flex-col items-center text-muted-foreground p-8 gap-3">
                            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
                            <p className="text-sm">Loading audio script...</p>
                          </div>
                        ) : (
                          <div className="w-full max-w-3xl mx-auto flex flex-col items-center space-y-6">
                            <div className="text-center space-y-2">
                              <Music className="h-12 w-12 text-accent-ink mx-auto" aria-hidden="true" />
                              <h2 className="font-serif text-xl font-normal text-foreground">
                                {ci.title}
                              </h2>
                              <p className="text-xs text-muted-foreground">
                                Kokoro TTS audio narration (pauses automatically for voice commands)
                              </p>
                            </div>
                            <div className="w-full">
                              <TTSAudioPlayer script={audioScript} contentId={ci.id} />
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {selectedFormat === "braille" && (
                    <Card className="rounded-2xl border-border">
                      <CardContent className="p-6 space-y-5">
                        {blobLoading ? (
                          <div className="space-y-2 max-w-[68ch]">
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-5/6" />
                            <Skeleton className="h-4 w-4/6" />
                          </div>
                        ) : blobContent ? (
                          <div className="space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary/60 p-4">
                              <div>
                                <p className="font-medium text-sm text-foreground">
                                  Grade 1 North American ASCII Braille (.brf)
                                </p>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  40 cells per line, 25 lines per page, formatted for embossers and refreshable displays.
                                </p>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                className="rounded-full bg-primary text-primary-foreground gap-1.5"
                                onClick={() => {
                                  const blob = new Blob([blobContent], { type: "text/plain;charset=utf-8" });
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement("a");
                                  a.href = url;
                                  a.download = `${ci?.title || "document"}-braille.brf`;
                                  a.click();
                                  URL.revokeObjectURL(url);
                                }}
                              >
                                <Download className="h-4 w-4" aria-hidden="true" />
                                Download .brf
                              </Button>
                            </div>

                            <div className="flex flex-wrap gap-5 font-mono text-xs text-muted-foreground tabular-nums">
                              <span>{blobContent.length.toLocaleString()} chars</span>
                              <span>{blobContent.split("\n").length.toLocaleString()} lines</span>
                              <span>Grade 1 BRF</span>
                            </div>

                            <pre
                              role="region"
                              aria-label="Braille content preview"
                              className="rounded-xl bg-background p-5 font-mono text-sm leading-relaxed overflow-auto max-h-[55vh] whitespace-pre border border-border/60"
                            >
                              {blobContent}
                            </pre>
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground py-8 text-center">
                            Braille export is pending faculty review and approval.
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {(selectedFormat === "high_contrast" || selectedFormat === "highContrast") && (
                    <Card className="rounded-2xl border-border">
                      <CardContent className="p-0">
                        {blobLoading || !pdfUrl ? (
                          <div className="flex flex-col items-center justify-center h-64 gap-3 text-muted-foreground">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
                            <p className="text-sm">
                              {!(ci as any)?.highContrastPath
                                ? "Accessible PDF copy is unavailable. Use Contrast mode in Bilingual Study for WCAG AAA rendering."
                                : "Loading accessible PDF..."}
                            </p>
                          </div>
                        ) : (
                          <iframe
                            src={pdfUrl}
                            title="Accessible PDF viewer"
                            className="w-full h-[78vh] border-0 rounded-2xl"
                          />
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {(selectedFormat === "simplified" || selectedFormat === "transcript") && (
                    <Card className="rounded-2xl border-border">
                      <CardContent className="p-6 space-y-4">
                        {selectedFormat === "simplified" && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/60">
                            <div className="space-y-0.5">
                              <p className="text-xs font-medium text-foreground">
                                Simplified Notes · {SUPPORTED_LANGUAGES[preferences.primaryLanguage].name} (
                                {SUPPORTED_LANGUAGES[preferences.primaryLanguage].nativeName})
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Matches your selected study language
                              </p>
                            </div>
                            <Select
                              value={preferences.primaryLanguage}
                              onValueChange={(v) =>
                                updatePreferences({ primaryLanguage: v as SupportedLanguage })
                              }
                            >
                              <SelectTrigger
                                className="w-[180px] h-9 text-xs rounded-full"
                                aria-label="Simplified notes language"
                                data-testid="select-simplified-language"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {SUPPORTED_LANGUAGE_CODES.map((code) => (
                                  <SelectItem key={code} value={code}>
                                    {SUPPORTED_LANGUAGES[code].name} ({SUPPORTED_LANGUAGES[code].nativeName})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        {blobLoading ? (
                          <div className="space-y-3">
                            {selectedFormat === "simplified" && preferences.primaryLanguage !== "en" && (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                                <span>
                                  Preparing {SUPPORTED_LANGUAGES[preferences.primaryLanguage].name} simplified notes...
                                </span>
                              </div>
                            )}
                            <Skeleton className="h-5 w-48" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-5/6" />
                          </div>
                        ) : blobContent ? (
                          <div className="reading-prose max-w-[68ch] whitespace-pre-wrap text-sm text-foreground">
                            {blobContent}
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            {selectedFormat === "simplified"
                              ? "Simplified version is awaiting faculty review."
                              : "Transcript is not ready yet."}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {selectedFormat === "original" && (
                    <Card className="rounded-2xl border-border">
                      <CardContent className="p-6 space-y-4">
                        <h2 className="font-serif text-xl font-normal text-foreground">
                          Source File
                        </h2>
                        {ci.originalFilePath && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-auto px-0 py-0 text-accent-ink underline hover:bg-transparent"
                              onClick={async () => {
                                try {
                                  const token = localStorage.getItem("auth_token");
                                  const res = await fetch(`/api/content/${ci.id}/format/original`, {
                                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                                  });
                                  if (!res.ok) {
                                    setFormatError(`Could not download original file (status ${res.status}).`);
                                    return;
                                  }
                                  const blob = await res.blob();
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement("a");
                                  a.href = url;
                                  a.download = ci.originalFilename || `${ci.title || "document"}`;
                                  document.body.appendChild(a);
                                  a.click();
                                  document.body.removeChild(a);
                                  URL.revokeObjectURL(url);
                                } catch {
                                  setFormatError("Network error downloading original file.");
                                }
                              }}
                              data-testid="button-download-original"
                            >
                              Download original file ({ci.originalFilename || "file"})
                            </Button>
                            {ci.fileSize && (
                              <span className="text-muted-foreground">({ci.fileSize})</span>
                            )}
                          </div>
                        )}
                        {Object.keys(FORMAT_COLUMN_MAP).some((f) => isFormatReady(f)) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="rounded-full gap-2"
                            onClick={downloadAllFormats}
                            disabled={isDownloadingAll}
                          >
                            {isDownloadingAll ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {isDownloadingAll ? "Downloading..." : "Download All Formats"}
                          </Button>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </div>

                {/* Right Sidebar Info */}
                <aside
                  className="lg:col-span-4 space-y-4"
                  aria-hidden={focusMode || undefined}
                  style={focusMode ? { display: "none" } : undefined}
                >
                  <Card className="rounded-2xl border-border">
                    <CardContent className="p-5 space-y-4">
                      <h2 className="font-serif text-lg font-normal text-foreground">Content Info</h2>
                      <dl className="divide-y divide-border/60 text-xs">
                        <div className="flex justify-between py-2">
                          <dt className="text-muted-foreground">Type</dt>
                          <dd className="capitalize font-medium text-foreground">{ci.type}</dd>
                        </div>
                        {ci.fileSize && (
                          <div className="flex justify-between py-2">
                            <dt className="text-muted-foreground">Size</dt>
                            <dd className="font-mono text-foreground">{ci.fileSize}</dd>
                          </div>
                        )}
                        <div className="flex justify-between py-2">
                          <dt className="text-muted-foreground">Status</dt>
                          <dd className="font-mono text-foreground capitalize">
                            {String(ci.publishStatus || "draft").replace("_", " ")}
                          </dd>
                        </div>
                      </dl>

                      <div className="space-y-2 pt-2 border-t border-border/60">
                        <p className="text-xs text-muted-foreground">Available Formats</p>
                        <TooltipProvider>
                          <div className="flex flex-wrap gap-1.5">
                            {formatKeys.map((f) => {
                              const ready = isFormatReady(f);
                              return (
                                <Tooltip key={f}>
                                  <TooltipTrigger asChild>
                                    <Badge
                                      variant={f === selectedFormat ? "default" : "outline"}
                                      className={`text-xs ${
                                        ready
                                          ? "cursor-pointer"
                                          : "cursor-not-allowed border-dashed text-muted-foreground line-through"
                                      }`}
                                      onClick={() => ready && handleFormatSwitch(f)}
                                      aria-disabled={!ready}
                                      data-testid={`button-format-${f}`}
                                    >
                                      {FORMAT_LABELS[f] || f}
                                    </Badge>
                                  </TooltipTrigger>
                                  {!ready && (
                                    <TooltipContent>
                                      <p>Awaiting conversion or review</p>
                                    </TooltipContent>
                                  )}
                                </Tooltip>
                              );
                            })}
                          </div>
                        </TooltipProvider>
                      </div>
                    </CardContent>
                  </Card>
                </aside>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Persistent Accessible Footer Control Bar (keeps all test hooks intact) */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 py-2 sticky bottom-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="hidden lg:flex items-center gap-1 border-r border-border pr-3 mr-1" role="group" aria-label="Format buttons">
            {["bilingual", "coach", "original", "transcript", "simplified", "audio", "braille"].map((f) => {
              const ready = isFormatReady(f);
              return (
                <Button
                  key={f}
                  variant={f === selectedFormat ? "default" : "ghost"}
                  size="sm"
                  className={`text-xs px-2.5 h-8 rounded-full ${
                    !ready ? "text-muted-foreground line-through" : ""
                  }`}
                  onClick={() => ready && handleFormatSwitch(f)}
                  disabled={!ready}
                  aria-pressed={f === selectedFormat}
                  aria-label={`Switch to ${FORMAT_LABELS[f] || f} format${!ready ? " (not yet available)" : ""}`}
                  data-testid={`button-footer-format-${f}`}
                >
                  {FORMAT_LABELS[f] || f}
                </Button>
              );
            })}
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs rounded-full min-h-9"
            onClick={() => {
              if (playing) {
                stopSpeech();
              } else {
                const textToRead =
                  blobContent ||
                  lessonData?.canonicalGraph?.extractedPages?.[0]?.rawText ||
                  ci.title;
                const locale =
                  selectedFormat === "simplified" || selectedFormat === "bilingual"
                    ? SUPPORTED_LANGUAGES[preferences.primaryLanguage]?.speechLocale || "en-IN"
                    : "en-IN";
                speakText(textToRead, locale, "footer");
              }
            }}
            aria-label={playing ? "Stop reading" : "Read aloud"}
            aria-pressed={playing}
            data-testid="button-tts"
          >
            {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {playing ? "Stop" : "Read"}
          </Button>

          <div className="hidden sm:flex items-center gap-2">
            <Type className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <Slider
              className="w-20"
              min={0.75}
              max={3.0}
              step={0.1}
              value={fontSize}
              onValueChange={setFontSize}
              aria-valuetext={`Font size: ${Math.round(fontSize[0] * 100)}%`}
              aria-label="Font size"
              data-testid="slider-viewer-font-size"
            />
            <span className="font-mono text-xs text-muted-foreground w-12 tabular-nums">
              {Math.round(fontSize[0] * 100)}%
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs rounded-full min-h-9"
            onClick={() =>
              updatePreferences({
                contrastMode: !preferences.contrastMode,
                ...(preferences.contrastMode ? { highContrastTheme: "off" } : {}),
              })
            }
            aria-label="Toggle high contrast"
            aria-pressed={preferences.contrastMode}
            data-testid="button-contrast"
          >
            <Contrast className="h-3.5 w-3.5" aria-hidden="true" />
            Contrast
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs rounded-full min-h-9"
            onClick={() => setFocusMode(!focusMode)}
            aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
            aria-pressed={focusMode}
            data-testid="button-focus-mode"
          >
            <Maximize className="h-3.5 w-3.5" aria-hidden="true" />
            Focus
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex flex-col items-end gap-0.5 min-w-[72px]">
            <span className="font-mono text-xs text-muted-foreground leading-none">Progress</span>
            <span className="font-mono text-xs font-medium tabular-nums text-foreground">
              {progress}%
            </span>
          </div>
          <div className="w-[100px] bg-secondary h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-300 ease-out"
              style={{ width: `${Math.min(100, progress)}%` }}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
