import { useEffect, useRef, useState, useCallback } from "react";
import { useLocation } from "wouter";
import { Mic, MicOff, HelpCircle } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useAccessibility } from "@/lib/accessibility-context";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@shared/lessonContract";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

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
  FORMAT_SIMPLIFIED: "Simplified notes",
  FORMAT_ORIGINAL: "Original view",
  FORMAT_HC: "High contrast PDF",
  FORMAT_BRAILLE: "Braille view",
  NAV_DASHBOARD: "Opening Dashboard",
  NAV_COURSES: "Opening Courses",
  NAV_ASSESSMENTS: "Opening Assessments",
  NAV_MESSAGES: "Opening Messages",
  NAV_ANNOUNCEMENTS: "Opening Announcements",
  NAV_PROFILE: "Opening Profile",
  NAV_BACK: "Going back",
  NAV_CONVERSIONS: "Opening Conversions",
  NAV_ANALYTICS: "Opening Analytics",
  LANG_SWITCH: "Language updated",
  DEPTH_SIMPLIFIED: "Simplified notes enabled",
  DEPTH_ORIGINAL: "Standard text enabled",
  LAYOUT_SIDE_BY_SIDE: "Side-by-side layout",
  LAYOUT_SINGLE: "Pure regional layout",
  LAYOUT_INLINE_TERMS: "Inline terms layout",
  A11Y_BIGGER_TEXT: "Bigger text",
  A11Y_SMALLER_TEXT: "Smaller text",
  A11Y_YELLOW_CONTRAST: "Yellow contrast enabled",
  A11Y_DARK_CONTRAST: "Dark contrast enabled",
  A11Y_HIGH_CONTRAST: "High contrast enabled",
  A11Y_DYSLEXIA_FONT: "Dyslexia font enabled",
  A11Y_RESET: "Display reset",
  HELP: "Showing voice commands",
  NOT_ON_VIEWER: "Open a lesson first",
};

const LANGUAGE_COMMANDS: { keywords: string[]; lang: SupportedLanguage }[] = [
  { keywords: ["hindi", "switch to hindi", "हिंदी"], lang: "hi" },
  { keywords: ["marathi", "switch to marathi", "मराठी"], lang: "mr" },
  { keywords: ["tamil", "switch to tamil", "தமிழ்"], lang: "ta" },
  { keywords: ["bengali", "bangla", "switch to bengali", "বাংলা"], lang: "bn" },
  { keywords: ["english", "switch to english"], lang: "en" },
];

const COMMAND_GROUPS = [
  {
    title: "Navigation",
    items: [
      "open dashboard / home",
      "open courses",
      "open assessments (students)",
      "open messages / inbox",
      "open announcements",
      "open profile",
      "go back",
    ],
  },
  {
    title: "Reader & Study",
    items: [
      "bilingual study / exam coach / audio",
      "simplified notes / standard text",
      "side by side / regional only / inline terms",
      "transcript / original / braille",
      "play / pause / faster / slower",
    ],
  },
  {
    title: "Languages",
    items: [
      "switch to Hindi, Marathi, Tamil, Bengali, or English",
    ],
  },
  {
    title: "Accessibility & Help",
    items: [
      "bigger text / smaller text",
      "yellow contrast / dark contrast / high contrast",
      "dyslexia font / reset display",
      "help / what can I say (or tap ?)",
    ],
  },
];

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
  const { preferences, updatePreferences, resetPreferences } = useAccessibility();
  const role = user?.role ?? "student";
  const isContentViewer = location.startsWith("/student/content/");

  const [isListening, setIsListening] = useState(false);
  const [lastCommand, setLastCommand] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const recognitionRef = useRef<any>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    setIsSupported(Boolean(SR));
  }, []);

  const speakConfirmation = useCallback((text: string) => {
    try {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-IN";
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
  }, []);

  const flashFeedback = useCallback(
    (message: string, speak = false) => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      setFeedback(message);
      feedbackTimerRef.current = setTimeout(() => setFeedback(null), 2600);
      if (speak) speakConfirmation(message);
    },
    [speakConfirmation]
  );

  const executeAction = useCallback(
    (action: string, payload?: { lang?: SupportedLanguage }) => {
      const prefix = role === "teacher" ? "/teacher" : role === "admin" ? "/admin" : "/student";

      const emitViewer = (detail: Record<string, any>) => {
        window.dispatchEvent(new CustomEvent("voice-command-viewer", { detail }));
        const msg = isContentViewer
          ? FEEDBACK_LABELS[action] || "Done"
          : FEEDBACK_LABELS.NOT_ON_VIEWER;
        flashFeedback(msg, true);
      };

      switch (action) {
        case "HELP":
          setHelpOpen(true);
          return flashFeedback(FEEDBACK_LABELS.HELP, true);
        case "NAV_BACK":
          flashFeedback(FEEDBACK_LABELS.NAV_BACK, true);
          return window.history.back();
        case "LANG_SWITCH": {
          if (!payload?.lang) return;
          updatePreferences({ primaryLanguage: payload.lang });
          const label = `Switched to ${SUPPORTED_LANGUAGES[payload.lang].name}`;
          flashFeedback(label, true);
          if (isContentViewer) {
            window.dispatchEvent(
              new CustomEvent("voice-command-viewer", { detail: { action: "FORMAT", format: "bilingual" } })
            );
          }
          return;
        }
        case "DEPTH_SIMPLIFIED":
          updatePreferences({ readingDepth: "simplified" });
          if (isContentViewer) {
            window.dispatchEvent(
              new CustomEvent("voice-command-viewer", { detail: { action: "FORMAT", format: "bilingual" } })
            );
          }
          return flashFeedback(FEEDBACK_LABELS.DEPTH_SIMPLIFIED, true);
        case "DEPTH_ORIGINAL":
          updatePreferences({ readingDepth: "original" });
          return flashFeedback(FEEDBACK_LABELS.DEPTH_ORIGINAL, true);
        case "LAYOUT_SIDE_BY_SIDE":
          updatePreferences({ bilingualMode: "side_by_side" });
          return flashFeedback(FEEDBACK_LABELS.LAYOUT_SIDE_BY_SIDE, true);
        case "LAYOUT_SINGLE":
          updatePreferences({ bilingualMode: "single" });
          return flashFeedback(FEEDBACK_LABELS.LAYOUT_SINGLE, true);
        case "LAYOUT_INLINE_TERMS":
          updatePreferences({ bilingualMode: "inline_terms" });
          return flashFeedback(FEEDBACK_LABELS.LAYOUT_INLINE_TERMS, true);
        case "A11Y_BIGGER_TEXT": {
          const next = Math.min(1.4, Number(((preferences.fontSize || 1) + 0.1).toFixed(2)));
          updatePreferences({ fontSize: next });
          return flashFeedback(`${FEEDBACK_LABELS.A11Y_BIGGER_TEXT} ${Math.round(next * 100)}%`, true);
        }
        case "A11Y_SMALLER_TEXT": {
          const next = Math.max(0.85, Number(((preferences.fontSize || 1) - 0.1).toFixed(2)));
          updatePreferences({ fontSize: next });
          return flashFeedback(`${FEEDBACK_LABELS.A11Y_SMALLER_TEXT} ${Math.round(next * 100)}%`, true);
        }
        case "A11Y_YELLOW_CONTRAST":
          updatePreferences({ contrastMode: true, highContrastTheme: "yellow_on_black" });
          return flashFeedback(FEEDBACK_LABELS.A11Y_YELLOW_CONTRAST, true);
        case "A11Y_DARK_CONTRAST":
          updatePreferences({ contrastMode: true, highContrastTheme: "dark_high_contrast" });
          return flashFeedback(FEEDBACK_LABELS.A11Y_DARK_CONTRAST, true);
        case "A11Y_HIGH_CONTRAST":
          updatePreferences({ contrastMode: true, highContrastTheme: "off" });
          return flashFeedback(FEEDBACK_LABELS.A11Y_HIGH_CONTRAST, true);
        case "A11Y_DYSLEXIA_FONT":
          updatePreferences({ dyslexiaFont: !preferences.dyslexiaFont });
          return flashFeedback(FEEDBACK_LABELS.A11Y_DYSLEXIA_FONT, true);
        case "A11Y_RESET":
          resetPreferences();
          return flashFeedback(FEEDBACK_LABELS.A11Y_RESET, true);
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
          flashFeedback(FEEDBACK_LABELS[action], true);
          return navigate(`${prefix}/dashboard`);
        case "NAV_COURSES":
          flashFeedback(FEEDBACK_LABELS[action], true);
          return navigate(
            role === "student"
              ? "/student/courses"
              : role === "teacher"
                ? "/teacher/courses"
                : "/admin/courses"
          );
        case "NAV_ASSESSMENTS":
          if (role !== "student") {
            return flashFeedback("Assessments are in the student workspace", true);
          }
          flashFeedback(FEEDBACK_LABELS[action], true);
          return navigate("/student/assessments");
        case "NAV_CONVERSIONS":
          if (role === "student") {
            return flashFeedback("Conversions are for faculty and admins", true);
          }
          flashFeedback(FEEDBACK_LABELS.NAV_CONVERSIONS, true);
          return navigate(`${prefix}/conversions`);
        case "NAV_ANALYTICS":
          if (role !== "admin") {
            return flashFeedback("Analytics are for administrators", true);
          }
          flashFeedback(FEEDBACK_LABELS.NAV_ANALYTICS, true);
          return navigate("/admin/analytics");
        case "NAV_MESSAGES":
          flashFeedback(FEEDBACK_LABELS[action], true);
          return navigate("/messages");
        case "NAV_ANNOUNCEMENTS":
          flashFeedback(FEEDBACK_LABELS[action], true);
          return navigate("/announcements");
        case "NAV_PROFILE":
          flashFeedback(FEEDBACK_LABELS[action], true);
          return onOpenProfile ? onOpenProfile() : navigate("/profile");
      }
    },
    [
      flashFeedback,
      isContentViewer,
      navigate,
      onOpenProfile,
      preferences.dyslexiaFont,
      preferences.fontSize,
      resetPreferences,
      role,
      updatePreferences,
    ]
  );

  const handleCommand = useCallback(
    (transcript: string) => {
      setLastCommand(transcript);
      if (
        transcript.includes("help") ||
        transcript.includes("what can i say") ||
        transcript.includes("commands")
      ) {
        return executeAction("HELP");
      }
      if (transcript.includes("go back") || transcript === "back") {
        return executeAction("NAV_BACK");
      }
      if (transcript.includes("reset display") || transcript.includes("reset accessibility")) {
        return executeAction("A11Y_RESET");
      }
      if (transcript.includes("bigger text") || transcript.includes("larger text") || transcript.includes("zoom in")) {
        return executeAction("A11Y_BIGGER_TEXT");
      }
      if (transcript.includes("smaller text") || transcript.includes("zoom out")) {
        return executeAction("A11Y_SMALLER_TEXT");
      }
      if (transcript.includes("yellow contrast")) {
        return executeAction("A11Y_YELLOW_CONTRAST");
      }
      if (transcript.includes("dark contrast")) {
        return executeAction("A11Y_DARK_CONTRAST");
      }
      if (transcript.includes("dyslexia")) {
        return executeAction("A11Y_DYSLEXIA_FONT");
      }
      if (transcript.includes("simplified notes") || transcript.includes("simple notes")) {
        return executeAction("DEPTH_SIMPLIFIED");
      }
      if (transcript.includes("standard text") || transcript.includes("normal text")) {
        return executeAction("DEPTH_ORIGINAL");
      }
      if (transcript.includes("side by side")) {
        return executeAction("LAYOUT_SIDE_BY_SIDE");
      }
      if (transcript.includes("inline terms")) {
        return executeAction("LAYOUT_INLINE_TERMS");
      }
      if (transcript.includes("regional only") || transcript.includes("pure ")) {
        return executeAction("LAYOUT_SINGLE");
      }
      if (transcript.includes("conversions") || transcript.includes("review queue")) {
        return executeAction("NAV_CONVERSIONS");
      }
      if (transcript.includes("analytics")) {
        return executeAction("NAV_ANALYTICS");
      }
      for (const langCmd of LANGUAGE_COMMANDS) {
        if (langCmd.keywords.some((kw) => transcript.includes(kw))) {
          return executeAction("LANG_SWITCH", { lang: langCmd.lang });
        }
      }
      for (const cmd of COMMANDS) {
        if (cmd.keywords.some((kw) => transcript.includes(kw))) {
          executeAction(cmd.action);
          return;
        }
      }
      flashFeedback(`Heard "${transcript}" — say "help" for commands`);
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

      <button
        type="button"
        onClick={() => setHelpOpen(true)}
        aria-label="Show voice commands help"
        title="Voice commands (say 'help')"
        data-testid="button-voice-help"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>

      {lastCommand && (
        <span className="text-xs text-muted-foreground hidden md:inline max-w-[140px] truncate">
          {lastCommand}
        </span>
      )}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Voice Commands</DialogTitle>
            <DialogDescription>
              Press Alt+M or tap the mic for one push-to-talk command. Active audio pauses automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {COMMAND_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1">
                <p className="font-mono text-xs text-accent-ink">{group.title}</p>
                <ul className="list-disc pl-5 text-xs text-foreground space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
