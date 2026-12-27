import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation } from "wouter";
import { Mic, MicOff } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

// ─── Types ────────────────────────────────────────────────────────────────────
interface VoiceCommandEngineProps {
  onPlayPause?: () => void;
  onSpeedUp?: () => void;
  onSlowDown?: () => void;
  onFormatChange?: (format: string) => void;
  onOpenProfile?: () => void;
  defaultEnabled?: boolean;
}

// ─── Command Map ──────────────────────────────────────────────────────────────
const COMMANDS: { keywords: string[]; action: string }[] = [
  { keywords: ["play", "start", "resume", "begin"], action: "PLAY" },
  { keywords: ["pause", "stop", "hold", "freeze"], action: "PAUSE" },
  { keywords: ["speed up", "faster", "increase speed"], action: "SPEED_UP" },
  { keywords: ["slow down", "slower", "decrease speed"], action: "SLOW_DOWN" },

  { keywords: ["bilingual", "hindi", "marathi", "tamil", "bengali", "study view"], action: "FORMAT_BILINGUAL" },
  { keywords: ["practice", "exam coach", "quiz me", "coach"], action: "FORMAT_COACH" },
  { keywords: ["audio", "listen", "read aloud", "read to me"], action: "FORMAT_AUDIO" },
  { keywords: ["simplified", "simple", "easy", "easy version"], action: "FORMAT_SIMPLIFIED" },
  { keywords: ["transcript", "transcription", "text version"], action: "FORMAT_TEXT" },
  { keywords: ["original", "default", "normal"], action: "FORMAT_ORIGINAL" },
  { keywords: ["high contrast", "contrast", "dark mode"], action: "FORMAT_HC" },
  { keywords: ["braille", "open braille"], action: "FORMAT_BRAILLE" },

  { keywords: ["go to dashboard", "dashboard", "home"], action: "NAV_DASHBOARD" },
  { keywords: ["go to courses", "open courses", "courses"], action: "NAV_COURSES" },
  { keywords: ["assessments", "open assessments", "quizzes"], action: "NAV_ASSESSMENTS" },
  { keywords: ["messages", "open messages", "inbox"], action: "NAV_MESSAGES" },
  { keywords: ["announcements"], action: "NAV_ANNOUNCEMENTS" },
  { keywords: ["profile", "edit profile", "accessibility settings"], action: "NAV_PROFILE" },
];

const FEEDBACK_LABELS: Record<string, string> = {
  PLAY: "Playing",
  PAUSE: "Paused",
  SPEED_UP: "Speed increased",
  SLOW_DOWN: "Speed decreased",
  FORMAT_BILINGUAL: "Bilingual view",
  FORMAT_COACH: "Exam Coach",
  FORMAT_AUDIO: "Audio view",
  FORMAT_TEXT: "Transcript view",
  FORMAT_SIMPLIFIED: "Simplified view",
  FORMAT_ORIGINAL: "Original view",
  FORMAT_HC: "High contrast",
  FORMAT_BRAILLE: "Braille view",
  NAV_DASHBOARD: "Opening Dashboard",
  NAV_COURSES: "Opening Courses",
  NAV_ASSESSMENTS: "Opening Assessments",
  NAV_MESSAGES: "Opening Messages",
  NAV_ANNOUNCEMENTS: "Opening Announcements",
  NAV_PROFILE: "Opening Profile",
  NOT_ON_VIEWER: "Open a lesson first",
};

/**
 * Push-to-talk voice command engine.
 * Always dispatches `accessed-audio-pause` before opening the microphone so
 * built-in TTS or audio playback never feeds back into SpeechRecognition.
 * Trigger by clicking the mic button or pressing Alt+M.
 */
export default function VoiceCommandEngine({
  onOpenProfile,
  defaultEnabled = false,
}: VoiceCommandEngineProps) {
  const [, navigate] = useLocation();
  const [location] = useLocation();
  const { user } = useAuth();
  const role = user?.role ?? "student";
  const isContentViewer = location.startsWith("/student/content") || location.startsWith("/teacher/content");

  const [isListening, setIsListening] = useState(false);
  const [lastCommand, setLastCommand] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(false);
  const recognitionRef = useRef<any>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    setIsSupported(Boolean(SR));
  }, []);

  const flashFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback(message);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 2400);
  }, []);

  const executeAction = useCallback(
    (action: string) => {
      const prefix = role === "teacher" ? "/teacher" : role === "admin" ? "/admin" : "/student";

      const emitViewer = (detail: Record<string, any>) => {
        window.dispatchEvent(new CustomEvent("voice-command-viewer", { detail }));
        flashFeedback(
          isContentViewer
            ? FEEDBACK_LABELS[action] || "Done"
            : FEEDBACK_LABELS.NOT_ON_VIEWER
        );
      };

      switch (action) {
        case "PLAY":
        case "PAUSE":
        case "SPEED_UP":
        case "SLOW_DOWN":
          return emitViewer({ action });
        case "FORMAT_BILINGUAL":
          return emitViewer({ action: "FORMAT", format: "bilingual" });
        case "FORMAT_COACH":
          return emitViewer({ action: "FORMAT", format: "coach" });
        case "FORMAT_AUDIO":
          return emitViewer({ action: "FORMAT", format: "audio" });
        case "FORMAT_TEXT":
          return emitViewer({ action: "FORMAT", format: "transcript" });
        case "FORMAT_SIMPLIFIED":
          return emitViewer({ action: "FORMAT", format: "simplified" });
        case "FORMAT_ORIGINAL":
          return emitViewer({ action: "FORMAT", format: "original" });
        case "FORMAT_HC":
          return emitViewer({ action: "FORMAT", format: "highContrast" });
        case "FORMAT_BRAILLE":
          return emitViewer({ action: "FORMAT", format: "braille" });
        case "NAV_DASHBOARD":
          flashFeedback(FEEDBACK_LABELS[action]);
          return navigate(`${prefix}/dashboard`);
        case "NAV_COURSES":
          flashFeedback(FEEDBACK_LABELS[action]);
          return navigate(`${prefix}/${role === "student" ? "courses" : "dashboard"}`);
        case "NAV_ASSESSMENTS":
          flashFeedback(FEEDBACK_LABELS[action]);
          return navigate(`${prefix}/assessments`);
        case "NAV_MESSAGES":
          flashFeedback(FEEDBACK_LABELS[action]);
          return navigate("/messages");
        case "NAV_ANNOUNCEMENTS":
          flashFeedback(FEEDBACK_LABELS[action]);
          return navigate("/announcements");
        case "NAV_PROFILE":
          flashFeedback(FEEDBACK_LABELS[action]);
          return onOpenProfile ? onOpenProfile() : navigate("/profile");
      }
    },
    [flashFeedback, isContentViewer, navigate, onOpenProfile, role]
  );

  const handleCommand = useCallback(
    (transcript: string) => {
      for (const cmd of COMMANDS) {
        if (cmd.keywords.some((kw) => transcript.includes(kw))) {
          setLastCommand(transcript);
          executeAction(cmd.action);
          return;
        }
      }
      setLastCommand(transcript);
      flashFeedback(`Heard "${transcript}" — try "bilingual", "braille", or "dashboard"`);
    },
    [executeAction, flashFeedback]
  );

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stop errors
    }
    setIsListening(false);
  }, []);

  const triggerPushToTalk = useCallback(() => {
    if (!isSupported) return;
    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    // Pause active speech synthesis and audio player before opening the mic
    window.speechSynthesis?.cancel();
    window.dispatchEvent(new CustomEvent("accessed-audio-pause"));
    window.dispatchEvent(new CustomEvent("voice-ptt-start"));

    const r = new SpeechRecognition();
    r.continuous = false; // single push-to-talk command avoids feedback loops
    r.interimResults = false;
    r.lang = "en-IN";
    r.maxAlternatives = 1;

    r.onresult = (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || "")
        .trim()
        .toLowerCase();
      if (transcript) handleCommand(transcript);
    };

    r.onerror = (event: any) => {
      if (event.error === "not-allowed") {
        flashFeedback("Microphone permission denied");
      } else if (event.error === "no-speech") {
        flashFeedback("No command heard");
      } else if (event.error !== "aborted") {
        flashFeedback(`Voice error: ${event.error}`);
      }
      setIsListening(false);
    };

    r.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = r;
    try {
      r.start();
      setIsListening(true);
      flashFeedback("Listening for one command...");
    } catch {
      setIsListening(false);
      flashFeedback("Could not start microphone");
    }
  }, [flashFeedback, handleCommand, isListening, isSupported, stopListening]);

  // Global keyboard shortcut: Alt+M for push-to-talk
  useEffect(() => {
    if (!isSupported) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        triggerPushToTalk();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSupported, triggerPushToTalk]);

  useEffect(() => {
    if (defaultEnabled && isSupported) {
      flashFeedback("Voice ready — press Alt+M or tap mic");
    }
  }, [defaultEnabled, flashFeedback, isSupported]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!isSupported) return null;

  return (
    <div className="relative flex items-center gap-2">
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-14 right-0 max-w-[calc(100vw-2rem)] truncate rounded-full bg-surface-inverse px-3 py-1.5 text-xs text-surface-inverse-foreground z-50 border border-white/10 shadow-md"
        >
          {feedback}
        </div>
      )}

      <button
        type="button"
        onClick={triggerPushToTalk}
        aria-pressed={isListening}
        title="Push-to-talk voice command (Alt+M). Pauses active audio before listening."
        aria-label={isListening ? "Stop listening for voice command" : "Speak a voice command (Alt+M)"}
        data-testid="button-voice-ptt"
        className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
          isListening
            ? "border-destructive bg-destructive text-destructive-foreground"
            : "border-border bg-card text-foreground hover:bg-secondary"
        }`}
      >
        {isListening ? (
          <Mic className="h-4 w-4" aria-hidden="true" />
        ) : (
          <MicOff className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {lastCommand && (
        <span className="text-xs text-muted-foreground hidden md:inline max-w-[140px] truncate">
          {lastCommand}
        </span>
      )}
    </div>
  );
}
