import { useState, useEffect, useRef } from "react";
import { useAccessibility } from "@/lib/accessibility-context";
import { Link } from "wouter";
import {
  ACCESSIBILITY_PRESETS,
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type BilingualDisplayMode,
  type HighContrastTheme,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { LiveReadingPreview } from "@/components/accessibility/live-reading-preview";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Volume2, RotateCcw } from "lucide-react";

export default function PreLoginAccessibilityPage() {
  const { preferences, updatePreferences, applyPreset, resetPreferences, storageError } =
    useAccessibility();
  const fontSize = String(Math.round(preferences.fontSize * 16));
  const contrastMode = preferences.contrastMode;
  const [playing, setPlaying] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(
    () => () => {
      if (utterance.current) {
        utterance.current.onend = null;
        utterance.current.onerror = null;
        utterance.current.onstart = null;
        window.speechSynthesis?.cancel();
      }
    },
    []
  );

  function playSample() {
    setSpeechError("");
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setSpeechError(
        "Speech playback is unavailable in this browser. Try another browser with text-to-speech support."
      );
      return;
    }
    if (utterance.current) {
      utterance.current.onend = null;
      utterance.current.onerror = null;
      utterance.current.onstart = null;
    }
    window.speechSynthesis.cancel();
    if (playing) {
      setPlaying(false);
      utterance.current = null;
      return;
    }
    const langMeta = SUPPORTED_LANGUAGES[preferences.primaryLanguage];
    const sample = new SpeechSynthesisUtterance(
      "Welcome to the Accessible Education Platform. Choose the reading preferences that work for you."
    );
    sample.lang = langMeta.speechLocale || "en-IN";
    sample.rate = preferences.ttsSpeed;
    sample.onstart = () => setPlaying(true);
    sample.onend = () => {
      setPlaying(false);
      utterance.current = null;
    };
    sample.onerror = () => {
      setPlaying(false);
      utterance.current = null;
      setSpeechError(
        "Speech could not play. Check your device's speech settings and try again."
      );
    };
    utterance.current = sample;
    try {
      window.speechSynthesis.speak(sample);
    } catch {
      sample.onerror?.(new Event("error") as SpeechSynthesisErrorEvent);
    }
  }

  const contrastSelectValue: HighContrastTheme | "black_on_white" =
    preferences.highContrastTheme !== "off"
      ? preferences.highContrastTheme
      : preferences.contrastMode
        ? "black_on_white"
        : "off";

  return (
    <div className="min-h-screen bg-background px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-[1120px] space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/login" data-testid="link-back-to-login">
            <Button variant="outline" className="rounded-full min-h-10 gap-2 border-border bg-card">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Login
            </Button>
          </Link>
          <Button
            variant="ghost"
            className="rounded-full min-h-10 gap-1.5 text-xs"
            onClick={resetPreferences}
            data-testid="button-reset-prefs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Defaults
          </Button>
        </div>

        <header className="space-y-2 pb-6 border-b border-border">
          <h1
            className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground"
            data-testid="text-pre-login-title"
          >
            Reading & Language Preferences
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-[65ch]">
            Set your language, spacing, contrast, and audio layers before signing in. Every choice
            applies right away and carries into your courses without requiring a disability label.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-6">
            <section
              aria-labelledby="starter-presets-heading"
              className="rounded-2xl border border-border bg-card p-6 space-y-4"
            >
              <div>
                <h2 id="starter-presets-heading" className="font-serif text-xl font-normal text-foreground">
                  Quick Starter Presets
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Pick a combination to start, then adjust any control below.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="group" aria-label="Accessibility presets">
                {ACCESSIBILITY_PRESETS.map((preset) => {
                  const isActive = preferences.activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => applyPreset(preset.id)}
                      data-testid={`prelogin-preset-${preset.id}`}
                      className={`rounded-xl border p-3.5 text-left transition-colors ${
                        isActive
                          ? "border-primary bg-accent text-foreground"
                          : "border-border bg-background hover:bg-secondary/70 text-foreground"
                      }`}
                    >
                      <span className="block text-sm font-medium">{preset.label}</span>
                      <span className="block text-xs text-muted-foreground mt-1 leading-snug">
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section
              aria-labelledby="modular-controls-heading"
              className="rounded-2xl border border-border bg-card p-6 space-y-5"
            >
              <h2 id="modular-controls-heading" className="font-serif text-xl font-normal text-foreground">
                Modular Display & Study Controls
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="prelogin-lang-select" className="text-xs">Study Language</Label>
                  <Select
                    value={preferences.primaryLanguage}
                    onValueChange={(value) =>
                      updatePreferences({ primaryLanguage: value as SupportedLanguage, activePreset: "custom" })
                    }
                  >
                    <SelectTrigger id="prelogin-lang-select" data-testid="select-primary-language">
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

                <div className="space-y-2">
                  <Label htmlFor="prelogin-bilingual-select" className="text-xs">Layout Mode</Label>
                  <Select
                    value={preferences.bilingualMode}
                    onValueChange={(value) =>
                      updatePreferences({ bilingualMode: value as BilingualDisplayMode, activePreset: "custom" })
                    }
                  >
                    <SelectTrigger id="prelogin-bilingual-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="side_by_side">Side by side</SelectItem>
                      <SelectItem value="inline_terms">Inline exam terms</SelectItem>
                      <SelectItem value="single">Primary only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="prelogin-depth-select" className="text-xs">Reading Depth</Label>
                  <Select
                    value={preferences.readingDepth}
                    onValueChange={(value) =>
                      updatePreferences({ readingDepth: value as ReadingDepthMode, activePreset: "custom" })
                    }
                  >
                    <SelectTrigger id="prelogin-depth-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="original">Standard text</SelectItem>
                      <SelectItem value="simplified">Simplified notes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-2">
                  <Label htmlFor="font-size-select">Font Size</Label>
                  <Select
                    value={fontSize}
                    onValueChange={(value) => updatePreferences({ fontSize: Number(value) / 16 })}
                  >
                    <SelectTrigger id="font-size-select" data-testid="select-font-size">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {![12, 14, 16, 18, 20, 24, 28].includes(Number(fontSize)) && (
                        <SelectItem value={fontSize}>Current ({Number(fontSize)}px)</SelectItem>
                      )}
                      <SelectItem value="12">Small (12px)</SelectItem>
                      <SelectItem value="14">Medium Small (14px)</SelectItem>
                      <SelectItem value="16">Medium (16px) — Default</SelectItem>
                      <SelectItem value="18">Medium Large (18px)</SelectItem>
                      <SelectItem value="20">Large (20px)</SelectItem>
                      <SelectItem value="24">Extra Large (24px)</SelectItem>
                      <SelectItem value="28">Maximum (28px)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="contrast-theme-select">Contrast Theme</Label>
                  <Select
                    value={contrastSelectValue}
                    onValueChange={(value) => {
                      if (value === "off") {
                        updatePreferences({ contrastMode: false, highContrastTheme: "off" });
                      } else if (value === "black_on_white") {
                        updatePreferences({ contrastMode: true, highContrastTheme: "off" });
                      } else {
                        updatePreferences({
                          contrastMode: true,
                          highContrastTheme: value as HighContrastTheme,
                        });
                      }
                    }}
                  >
                    <SelectTrigger id="contrast-theme-select" data-testid="select-contrast-theme">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="off">Standard</SelectItem>
                      <SelectItem value="black_on_white">Black on white</SelectItem>
                      <SelectItem value="dark_high_contrast">White on black</SelectItem>
                      <SelectItem value="yellow_on_black">Yellow on black</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="divide-y divide-border/60 border-t border-border/60 pt-1">
                <div className="flex items-center justify-between py-3.5 gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="contrast-toggle">High Contrast Mode</Label>
                    <p className="text-xs text-muted-foreground">
                      Increases text and border contrast for better visibility.
                    </p>
                  </div>
                  <Switch
                    id="contrast-toggle"
                    checked={contrastMode}
                    onCheckedChange={(value) =>
                      updatePreferences({ contrastMode: value, ...(value ? {} : { highContrastTheme: "off" }) })
                    }
                    data-testid="switch-contrast"
                  />
                </div>

                <div className="flex items-center justify-between py-3.5 gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="dyslexia-toggle">Dyslexia-Friendly Typography</Label>
                    <p className="text-xs text-muted-foreground">
                      Applies Atkinson Hyperlegible with wider word and line spacing.
                    </p>
                  </div>
                  <Switch
                    id="dyslexia-toggle"
                    checked={preferences.dyslexiaFont}
                    onCheckedChange={(value) =>
                      updatePreferences({
                        dyslexiaFont: value,
                        lineSpacing: value ? Math.max(1.9, preferences.lineSpacing) : 1.6,
                      })
                    }
                    data-testid="switch-prelogin-dyslexia"
                  />
                </div>

                <div className="flex items-center justify-between py-3.5 gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="captions-toggle">Captions & Transcripts</Label>
                    <p className="text-xs text-muted-foreground">
                      Shows synchronized lecture captions inside audio and video lessons.
                    </p>
                  </div>
                  <Switch
                    id="captions-toggle"
                    checked={preferences.captionsEnabled}
                    onCheckedChange={(value) => updatePreferences({ captionsEnabled: value })}
                  />
                </div>

                <div className="flex items-center justify-between py-3.5 gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="braille-toggle">Braille Export Ready</Label>
                    <p className="text-xs text-muted-foreground">
                      Surfaces Grade 1 BRF download and preview tools in lessons.
                    </p>
                  </div>
                  <Switch
                    id="braille-toggle"
                    checked={preferences.brailleReady}
                    onCheckedChange={(value) => updatePreferences({ brailleReady: value })}
                  />
                </div>
              </div>
            </section>
          </div>

          <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
            <section
              aria-labelledby="live-preview-heading"
              className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-6 space-y-5"
            >
              <div className="space-y-1">
                <h2 id="live-preview-heading" className="font-serif text-xl font-normal text-surface-inverse-foreground">
                  Live Lesson Preview
                </h2>
                <p className="text-xs text-surface-inverse-muted">
                  Updates instantly as you switch languages, spacing, or contrast modes.
                </p>
              </div>

              <LiveReadingPreview
                primaryLanguage={preferences.primaryLanguage}
                bilingualMode={preferences.bilingualMode}
                readingDepth={preferences.readingDepth}
                dyslexiaFont={preferences.dyslexiaFont}
                lineSpacing={preferences.lineSpacing}
                captionsEnabled={preferences.captionsEnabled}
                brailleReady={preferences.brailleReady}
              />

              <div className="space-y-3 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-surface-inverse-foreground">
                    Text-to-Speech Demo
                  </span>
                  <span className="font-mono text-xs text-surface-inverse-accent">
                    {SUPPORTED_LANGUAGES[preferences.primaryLanguage].speechLocale}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  onClick={playSample}
                  aria-pressed={playing}
                  className="w-full min-h-11 rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary gap-2"
                  data-testid="button-tts-demo"
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  {playing ? "Stop Sample" : "Play Sample Text"}
                </Button>
                {playing && (
                  <p className="text-xs text-surface-inverse-muted" role="status">
                    Playing sample in {SUPPORTED_LANGUAGES[preferences.primaryLanguage].speechLocale}
                  </p>
                )}
                {speechError && (
                  <p role="alert" className="text-xs text-red-200">
                    {speechError}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-surface-inverse-card p-3.5 text-xs text-surface-inverse-muted">
                {storageError
                  ? "Settings apply now, but this browser could not save them across reloads."
                  : "Settings are saved in this browser and carry into your account after sign-in."}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
