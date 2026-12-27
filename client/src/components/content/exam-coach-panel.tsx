import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type ExamCoachFeedback,
  type ExamCoachQuestion,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { fetchWithAuth } from "@/lib/queryClient";
import { useAccessibility } from "@/lib/accessibility-context";
import { useOnlineStatus } from "@/lib/offline-store";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Mic, Square, Send, CheckCircle2, AlertCircle, WifiOff } from "lucide-react";

interface ExamCoachPanelProps {
  contentId: string;
  onPauseAudio?: () => void;
}

export function ExamCoachPanel({ contentId, onPauseAudio }: ExamCoachPanelProps) {
  const { preferences } = useAccessibility();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();

  const [studentLang, setStudentLang] = useState<SupportedLanguage>(
    preferences.primaryLanguage || "hi"
  );
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>("");
  const [answer, setAnswer] = useState("");
  const [inputMode, setInputMode] = useState<"text" | "voice">("text");
  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [latestFeedback, setLatestFeedback] = useState<ExamCoachFeedback | null>(null);
  const recognitionRef = useRef<any>(null);
  const startedAtRef = useRef<number>(Date.now());

  const cacheKey = `accessed_coach_q:${contentId}:${studentLang}`;
  const cachedQuestions: ExamCoachQuestion[] = (() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? (JSON.parse(raw) as ExamCoachQuestion[]) : [];
    } catch {
      return [];
    }
  })();

  const { data: qData, isLoading: qLoading } = useQuery<{
    contentId: string;
    language: SupportedLanguage;
    questions: ExamCoachQuestion[];
  }>({
    queryKey: ["exam-coach-questions", contentId, studentLang],
    queryFn: async () => {
      const data = await fetchWithAuth(
        `/api/content/${contentId}/exam-coach/questions?lang=${studentLang}`
      );
      try {
        if (Array.isArray(data?.questions)) {
          localStorage.setItem(cacheKey, JSON.stringify(data.questions));
        }
      } catch {
        // ignore storage quota errors
      }
      return data;
    },
    enabled: isOnline,
    retry: isOnline ? 1 : false,
  });

  const { data: attempts = [] } = useQuery<any[]>({
    queryKey: ["exam-coach-attempts", contentId],
    queryFn: () => fetchWithAuth(`/api/content/${contentId}/exam-coach/attempts`),
    enabled: isOnline,
    retry: isOnline ? 1 : false,
  });

  const questions = qData?.questions || cachedQuestions;
  const activeQuestion =
    questions.find((q) => q.id === selectedQuestionId) || questions[0] || null;

  useEffect(() => {
    if (!selectedQuestionId && questions[0]) {
      setSelectedQuestionId(questions[0].id);
    }
  }, [questions, selectedQuestionId]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const stopRecording = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsRecording(false);
  };

  const toggleVoiceInput = () => {
    setVoiceError("");
    if (isRecording) {
      stopRecording();
      return;
    }

    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError("Voice input is unavailable in this browser. Type your answer below instead.");
      return;
    }

    // Pause any active audio/TTS before starting microphone capture
    onPauseAudio?.();
    window.dispatchEvent(new CustomEvent("accessed-audio-pause"));
    window.dispatchEvent(new CustomEvent("voice-ptt-start"));

    const rec = new SR();
    rec.lang = SUPPORTED_LANGUAGES[studentLang].speechLocale || "hi-IN";
    rec.continuous = true;
    rec.interimResults = false;

    rec.onresult = (event: any) => {
      let chunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          chunk += event.results[i][0].transcript + " ";
        }
      }
      if (chunk.trim()) {
        setAnswer((prev) => (prev ? `${prev} ${chunk.trim()}` : chunk.trim()));
        setInputMode("voice");
      }
    };
    rec.onerror = (event: any) => {
      if (event.error === "not-allowed") {
        setVoiceError("Microphone permission denied. Enable it in browser settings or type below.");
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        setVoiceError(`Voice capture error (${event.error}). Try again or type below.`);
      }
      setIsRecording(false);
    };
    rec.onend = () => setIsRecording(false);

    recognitionRef.current = rec;
    try {
      rec.start();
      setIsRecording(true);
    } catch {
      setVoiceError("Could not start microphone. Type your answer below instead.");
      setIsRecording(false);
    }
  };

  const evaluateMutation = useMutation({
    mutationFn: async () => {
      if (!activeQuestion) throw new Error("Select a question first.");
      const token = localStorage.getItem("auth_token");
      const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const res = await fetch(`/api/content/${contentId}/exam-coach/evaluate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          questionId: activeQuestion.id,
          studentLanguage: studentLang,
          studentAnswer: answer.trim(),
          inputMode,
          durationSec,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Could not evaluate answer.");
      }
      return res.json() as Promise<{ attempt: any; feedback: ExamCoachFeedback }>;
    },
    onSuccess: (data) => {
      setLatestFeedback(data.feedback);
      queryClient.invalidateQueries({ queryKey: ["exam-coach-attempts", contentId] });
      toast({
        title: "Feedback ready",
        description: `Concept score ${data.feedback.conceptualScore}% · Exam English ${data.feedback.englishReadinessScore}%`,
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Evaluation failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (qLoading) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 flex items-center gap-3 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
        <span className="text-sm">Loading practice questions...</span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start" data-testid="exam-coach-panel">
      {/* Main Practice Column */}
      <div className="lg:col-span-8 space-y-6">
        <section className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-serif text-2xl font-normal text-foreground">
                Active-Recall Exam Coach
              </h2>
              <p className="text-xs text-muted-foreground">
                Answer aloud or in text using your comfort language. Understanding is graded
                separately from English grammar.
              </p>
            </div>
            <div className="w-[180px]">
              <label htmlFor="coach-lang" className="sr-only">
                Answer language
              </label>
              <Select
                value={studentLang}
                onValueChange={(v) => {
                  setStudentLang(v as SupportedLanguage);
                  setLatestFeedback(null);
                }}
              >
                <SelectTrigger id="coach-lang" className="h-10" data-testid="select-coach-language">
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
          </div>

          {!isOnline && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-accent/50 p-3.5 text-xs text-foreground"
              data-testid="exam-coach-offline-notice"
            >
              <WifiOff className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                You are offline. You can review cached practice questions and draft your answer below,
                then reconnect to submit for AI grading and English exam phrasing feedback.
              </p>
            </div>
          )}

          {questions.length > 1 && (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Practice questions">
              {questions.map((q, idx) => {
                const selected = activeQuestion?.id === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setSelectedQuestionId(q.id);
                      setLatestFeedback(null);
                      setAnswer("");
                      startedAtRef.current = Date.now();
                    }}
                    className={`rounded-full px-4 py-2 text-xs font-medium border transition-colors ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-secondary"
                    }`}
                  >
                    Question {idx + 1} · {q.maxMarks} marks
                  </button>
                );
              })}
            </div>
          )}

          {activeQuestion ? (
            <div className="space-y-4 pt-2 border-t border-border/60">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-accent-ink">Page {activeQuestion.pageNumber}</span>
                  <Badge variant="outline" className="text-xs capitalize">
                    {activeQuestion.difficulty}
                  </Badge>
                </div>
                <p className="text-base font-medium text-foreground leading-relaxed">
                  {activeQuestion.promptEn}
                </p>
                {activeQuestion.promptLocalized && (
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {activeQuestion.promptLocalized}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label htmlFor="coach-answer" className="block text-xs font-medium text-muted-foreground">
                  Your explanation ({SUPPORTED_LANGUAGES[studentLang].name}, Hinglish, or English)
                </label>
                <Textarea
                  id="coach-answer"
                  rows={5}
                  value={answer}
                  onChange={(e) => {
                    setAnswer(e.target.value);
                    if (inputMode === "voice" && !isRecording) setInputMode("text");
                  }}
                  placeholder="Type or speak your answer in your own words. Grammar is not penalized."
                  className="rounded-xl resize-y"
                  data-testid="textarea-coach-answer"
                />
                {voiceError && (
                  <p role="alert" className="text-xs text-destructive">
                    {voiceError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant={isRecording ? "destructive" : "outline"}
                  size="sm"
                  className="rounded-full min-h-10 px-4 gap-2 text-xs"
                  onClick={toggleVoiceInput}
                  data-testid="button-coach-voice"
                >
                  {isRecording ? (
                    <>
                      <Square className="h-3.5 w-3.5" aria-hidden="true" /> Stop Listening
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" /> Speak Answer
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground min-h-10 px-5 gap-2 text-xs"
                  disabled={!isOnline || answer.trim().length < 2 || evaluateMutation.isPending}
                  onClick={() => evaluateMutation.mutate()}
                  data-testid="button-coach-submit"
                >
                  {!isOnline ? (
                    <>
                      <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> Connect to Grade
                    </>
                  ) : evaluateMutation.isPending ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Checking
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden="true" /> Check Understanding
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No practice questions are available for this lesson yet.
            </p>
          )}
        </section>

        {/* Evaluation Feedback */}
        {latestFeedback && (
          <section
            aria-label="Exam coach evaluation"
            className="rounded-2xl border border-border bg-card p-6 space-y-5"
            data-testid="coach-feedback-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/60">
              <h3 className="font-serif text-xl font-normal text-foreground">
                Evaluation & Exam Bridge
              </h3>
              <span className="font-mono text-xs text-muted-foreground">
                {latestFeedback.provider.startsWith("stub")
                  ? "Practice rubric mode"
                  : latestFeedback.provider}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-4">
              <div className="rounded-xl bg-secondary/50 p-4 space-y-1">
                <dt className="font-mono text-xs text-muted-foreground">Conceptual accuracy</dt>
                <dd className="font-serif text-3xl font-normal text-foreground tabular-nums">
                  {latestFeedback.conceptualScore}%
                </dd>
              </div>
              <div className="rounded-xl bg-secondary/50 p-4 space-y-1">
                <dt className="font-mono text-xs text-muted-foreground">English exam readiness</dt>
                <dd className="font-serif text-3xl font-normal text-foreground tabular-nums">
                  {latestFeedback.englishReadinessScore}%
                </dd>
              </div>
            </dl>

            <div className="space-y-1.5">
              <p className="font-mono text-xs text-accent-ink">
                Feedback ({SUPPORTED_LANGUAGES[studentLang].nativeName})
              </p>
              <p className="text-sm text-foreground leading-relaxed">
                {latestFeedback.feedbackInStudentLanguage}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border/60">
              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-accent-ink" aria-hidden="true" />
                  Concepts covered ({latestFeedback.matchedConcepts.length})
                </p>
                {latestFeedback.matchedConcepts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">None matched yet.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-foreground list-disc list-inside">
                    {latestFeedback.matchedConcepts.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
                  Missing steps ({latestFeedback.missingConcepts.length})
                </p>
                {latestFeedback.missingConcepts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">All key points covered.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-foreground list-disc list-inside">
                    {latestFeedback.missingConcepts.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-surface-inverse text-surface-inverse-foreground p-5 space-y-2">
              <p className="font-mono text-xs text-surface-inverse-accent">
                Model English exam answer (cited Page {latestFeedback.sourcePageCitations.join(", ")})
              </p>
              <p className="text-sm leading-relaxed">{latestFeedback.modelEnglishAnswer}</p>
            </div>
          </section>
        )}
      </div>

      {/* Right Rail: Key Terms & Recent Attempts */}
      <aside className="lg:col-span-4 space-y-5">
        {activeQuestion && activeQuestion.keyTerms.length > 0 && (
          <section className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-5 space-y-3">
            <h3 className="font-serif text-lg font-normal">Terms to keep in English</h3>
            <p className="text-xs text-surface-inverse-muted">
              Use these exact words when writing formal university answers.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {activeQuestion.keyTerms.map((term) => (
                <span
                  key={term}
                  className="rounded-md bg-surface-inverse-card px-2.5 py-1 text-xs font-mono text-surface-inverse-accent"
                >
                  {term}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg font-normal text-foreground">Recent Attempts</h3>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {attempts.length}
            </span>
          </div>
          {attempts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Submit your first practice answer to track concept mastery over time.
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {attempts.slice(0, 6).map((a: any) => (
                <li key={a.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-accent-ink uppercase">
                      {a.studentLanguage || "hi"} · {a.inputMode || "text"}
                    </span>
                    <span className="font-mono text-foreground tabular-nums">
                      {a.conceptualScore ?? 0}% / {a.englishReadinessScore ?? 0}%
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{a.studentAnswer}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}
