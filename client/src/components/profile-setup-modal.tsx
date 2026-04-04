import { useState, useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { useAccessibility } from "@/lib/accessibility-context";
import { DISABILITY_LABELS, type DisabilityType } from "@/lib/types";
import {
  ACCESSIBILITY_PRESETS,
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type AccessibilityPresetId,
  type BilingualDisplayMode,
  type HighContrastTheme,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { LiveReadingPreview } from "@/components/accessibility/live-reading-preview";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const DISABILITIES: DisabilityType[] = [
  "blind", "low_vision", "deaf", "hard_of_hearing",
  "mute", "speech_impaired", "adhd", "dyslexia",
  "autism", "cognitive", "motor", "other",
];

const CONTRAST_OPTIONS: Array<{ value: HighContrastTheme | "black_on_white"; label: string }> = [
  { value: "off", label: "Standard" },
  { value: "black_on_white", label: "Black on white" },
  { value: "dark_high_contrast", label: "White on black" },
  { value: "yellow_on_black", label: "Yellow on black" },
];

export function ProfileSetupModal() {
  const { showProfileSetup, setShowProfileSetup, user, updateLocalUser } = useAuth();
  const { toast } = useToast();
  const { preferences, updatePreferences } = useAccessibility();

  const [step, setStep] = useState(1);
  const [selected, setSelected] = useState<DisabilityType[]>(
    (user?.disabilities as DisabilityType[]) ?? []
  );
  const [showOptionalTags, setShowOptionalTags] = useState(false);

  // Step 1: label-free presets & language layers
  const [activePreset, setActivePreset] = useState<AccessibilityPresetId>("custom");
  const [primaryLanguage, setPrimaryLanguage] = useState<SupportedLanguage>("hi");
  const [bilingualMode, setBilingualMode] = useState<BilingualDisplayMode>("side_by_side");
  const [readingDepth, setReadingDepth] = useState<ReadingDepthMode>("original");

  // Step 2: reading & interaction controls
  const [fontSize, setFontSize] = useState([1.0]);
  const [ttsSpeed, setTtsSpeed] = useState([1.0]);
  const [lineSpacing, setLineSpacing] = useState([1.6]);
  const [extendedTime, setExtendedTime] = useState([1.0]);
  const [contrastMode, setContrastMode] = useState(false);
  const [highContrastTheme, setHighContrastTheme] = useState<HighContrastTheme>("off");
  const [dyslexiaFont, setDyslexiaFont] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [brailleReady, setBrailleReady] = useState(false);
  const [voiceNavigationEnabled, setVoiceNavigationEnabled] = useState(false);

  // Step 3: optional assistive hardware
  const [screenReader, setScreenReader] = useState("none");
  const [brailleDisplay, setBrailleDisplay] = useState("none");
  const [aacDeviceModel, setAacDeviceModel] = useState("none");

  const [complete, setComplete] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!showProfileSetup) return;
    setStep(1);
    setComplete(false);
    setActivePreset(preferences.activePreset);
    setPrimaryLanguage(preferences.primaryLanguage);
    setBilingualMode(preferences.bilingualMode);
    setReadingDepth(preferences.readingDepth);
    setFontSize([preferences.fontSize]);
    setTtsSpeed([preferences.ttsSpeed]);
    setLineSpacing([preferences.lineSpacing]);
    setExtendedTime([preferences.extendedTimeMultiplier]);
    setContrastMode(preferences.contrastMode);
    setHighContrastTheme(preferences.highContrastTheme);
    setDyslexiaFont(preferences.dyslexiaFont);
    setCaptionsEnabled(preferences.captionsEnabled);
    setBrailleReady(preferences.brailleReady);
    setVoiceNavigationEnabled(preferences.voiceNavigationEnabled);
    setScreenReader(preferences.screenReader || "none");
    setBrailleDisplay(preferences.brailleDisplay || "none");
    setAacDeviceModel(preferences.aacDeviceModel || "none");
    setSelected((user?.disabilities as DisabilityType[]) ?? []);
    setShowOptionalTags(((user?.disabilities as DisabilityType[]) ?? []).length > 0);
  }, [user, showProfileSetup]);

  const handleApplyPreset = (presetId: AccessibilityPresetId) => {
    const preset = ACCESSIBILITY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(presetId);
    if (preset.patch.primaryLanguage) setPrimaryLanguage(preset.patch.primaryLanguage);
    if (preset.patch.bilingualMode) setBilingualMode(preset.patch.bilingualMode);
    if (preset.patch.readingDepth) setReadingDepth(preset.patch.readingDepth);
    if (preset.patch.fontSize !== undefined) setFontSize([preset.patch.fontSize]);
    if (preset.patch.ttsSpeed !== undefined) setTtsSpeed([preset.patch.ttsSpeed]);
    if (preset.patch.lineSpacing !== undefined) setLineSpacing([preset.patch.lineSpacing]);
    if (preset.patch.extendedTimeMultiplier !== undefined) {
      setExtendedTime([preset.patch.extendedTimeMultiplier]);
    }
    if (preset.patch.contrastMode !== undefined) setContrastMode(preset.patch.contrastMode);
    if (preset.patch.highContrastTheme) setHighContrastTheme(preset.patch.highContrastTheme);
    if (preset.patch.dyslexiaFont !== undefined) setDyslexiaFont(preset.patch.dyslexiaFont);
    if (preset.patch.captionsEnabled !== undefined) setCaptionsEnabled(preset.patch.captionsEnabled);
    if (preset.patch.brailleReady !== undefined) setBrailleReady(preset.patch.brailleReady);
    if (preset.patch.voiceNavigationEnabled !== undefined) {
      setVoiceNavigationEnabled(preset.patch.voiceNavigationEnabled);
    }
  };

  const toggleDisability = (d: DisabilityType) => {
    setSelected((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );
  };

  const contrastSelectValue: HighContrastTheme | "black_on_white" =
    highContrastTheme !== "off"
      ? highContrastTheme
      : contrastMode
        ? "black_on_white"
        : "off";

  const handleContrastSelect = (value: HighContrastTheme | "black_on_white") => {
    if (value === "off") {
      setContrastMode(false);
      setHighContrastTheme("off");
    } else if (value === "black_on_white") {
      setContrastMode(true);
      setHighContrastTheme("off");
    } else {
      setContrastMode(true);
      setHighContrastTheme(value);
    }
  };

  const getActiveLayerList = () => {
    const layers: string[] = [];
    if (primaryLanguage !== "en") layers.push(`${SUPPORTED_LANGUAGES[primaryLanguage].name} bilingual`);
    if (readingDepth === "simplified") layers.push("simplified");
    if (dyslexiaFont) layers.push("dyslexia_font");
    if (contrastMode) layers.push("high_contrast");
    if (captionsEnabled) layers.push("captions");
    if (brailleReady) layers.push("braille");
    if (voiceNavigationEnabled) layers.push("voice_nav");
    return layers;
  };

  const handleSave = async () => {
    if (!user || saving) return;
    setSaving(true);
    const activeModules = getActiveLayerList();
    const nextPrefs = {
      fontSize: fontSize[0],
      ttsSpeed: ttsSpeed[0],
      extendedTimeMultiplier: extendedTime[0],
      contrastMode,
      highContrastTheme,
      primaryLanguage,
      secondaryLanguage: "en" as SupportedLanguage,
      bilingualMode,
      readingDepth,
      dyslexiaFont,
      lineSpacing: lineSpacing[0],
      captionsEnabled,
      brailleReady,
      voiceNavigationEnabled,
      voiceEnabled: voiceNavigationEnabled,
      activePreset,
      screenReader: screenReader === "none" ? "" : screenReader,
      brailleDisplay: brailleDisplay === "none" ? "" : brailleDisplay,
      aacDeviceModel: aacDeviceModel === "none" ? "" : aacDeviceModel,
    };

    try {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/users/${user.id}/accessibility-profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          disabilities: selected,
          preferences: nextPrefs,
          activeModules,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Could not save preferences.");
      }
      const updatedUser = await res.json();
      updatePreferences(nextPrefs);
      if (updatedUser?.id) {
        updateLocalUser(updatedUser);
      }
      setComplete(true);
      setTimeout(() => {
        setShowProfileSetup(false);
        setComplete(false);
        setStep(1);
        setSaving(false);
        toast({
          title: "Preferences saved",
          description: `${activeModules.length} reading and study layer${activeModules.length === 1 ? "" : "s"} active.`,
        });
      }, 900);
    } catch (error: any) {
      setSaving(false);
      toast({
        title: "Save failed",
        description: error.message || "Could not save profile. Try again.",
        variant: "destructive",
      });
    }
  };

  if (!showProfileSetup) return null;

  const activeCount = getActiveLayerList().length;

  return (
    <Dialog open={showProfileSetup} onOpenChange={setShowProfileSetup}>
      <DialogContent
        className="sm:max-w-[660px] max-h-[90dvh] overflow-y-auto bg-card border border-border rounded-2xl"
        aria-labelledby="profile-setup-title"
        aria-modal="true"
      >
        {complete ? (
          <div className="flex flex-col items-center justify-center py-12 gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Check className="h-7 w-7" aria-hidden="true" />
            </div>
            <h2 className="font-serif text-xl font-normal text-foreground" role="alert">
              Preferences saved
            </h2>
            <p className="text-sm text-muted-foreground text-center">
              {activeCount} modular study layer{activeCount === 1 ? "" : "s"} are now active across your courses.
            </p>
          </div>
        ) : (
          <>
            <DialogHeader className="space-y-1">
              <DialogTitle id="profile-setup-title" className="font-serif text-2xl font-normal text-foreground">
                Study & Accessibility Layers
              </DialogTitle>
              <p className="text-xs text-muted-foreground" aria-label={`Step ${step} of 3`}>
                Step {step} of 3 · No diagnosis required; combine any layers you need
              </p>
            </DialogHeader>

            <div className="flex items-center gap-2 py-1" aria-hidden="true">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    s <= step ? "bg-primary" : "bg-secondary"
                  }`}
                />
              ))}
            </div>

            {step === 1 && (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <p className="text-sm font-medium text-foreground">Start with a preset (optional)</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="Starter presets">
                    {ACCESSIBILITY_PRESETS.map((preset) => {
                      const isActive = activePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleApplyPreset(preset.id)}
                          data-testid={`preset-${preset.id}`}
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            isActive
                              ? "border-primary bg-accent text-foreground"
                              : "border-border bg-card hover:bg-secondary/60 text-foreground"
                          }`}
                        >
                          <span className="block text-sm font-medium">{preset.label}</span>
                          <span className="block text-xs text-muted-foreground mt-0.5 leading-snug">
                            {preset.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-border/60 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="modal-primary-lang" className="text-xs">Study Language</Label>
                    <Select
                      value={primaryLanguage}
                      onValueChange={(v) => {
                        setPrimaryLanguage(v as SupportedLanguage);
                        setActivePreset("custom");
                      }}
                    >
                      <SelectTrigger id="modal-primary-lang" data-testid="select-primary-language">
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

                  <div className="space-y-1.5">
                    <Label htmlFor="modal-bilingual-mode" className="text-xs">Layout Mode</Label>
                    <Select
                      value={bilingualMode}
                      onValueChange={(v) => {
                        setBilingualMode(v as BilingualDisplayMode);
                        setActivePreset("custom");
                      }}
                    >
                      <SelectTrigger id="modal-bilingual-mode" data-testid="select-bilingual-mode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="side_by_side">Side by side</SelectItem>
                        <SelectItem value="inline_terms">Inline exam terms</SelectItem>
                        <SelectItem value="single">Primary only</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="modal-reading-depth" className="text-xs">Reading Depth</Label>
                    <Select
                      value={readingDepth}
                      onValueChange={(v) => {
                        setReadingDepth(v as ReadingDepthMode);
                        setActivePreset("custom");
                      }}
                    >
                      <SelectTrigger id="modal-reading-depth" data-testid="select-reading-depth">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="original">Standard text</SelectItem>
                        <SelectItem value="simplified">Simplified notes</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                <p className="text-sm font-medium text-foreground">Configure your preferences</p>

                <LiveReadingPreview
                  compact
                  primaryLanguage={primaryLanguage}
                  bilingualMode={bilingualMode}
                  readingDepth={readingDepth}
                  dyslexiaFont={dyslexiaFont}
                  lineSpacing={lineSpacing[0]}
                  captionsEnabled={captionsEnabled}
                  brailleReady={brailleReady}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="font-size" className="text-xs">
                      Font Size: {Math.round(fontSize[0] * 100)}%
                    </Label>
                    <Slider
                      id="font-size"
                      min={0.75}
                      max={2.0}
                      step={0.05}
                      value={fontSize}
                      onValueChange={setFontSize}
                      aria-valuetext={`Font size: ${fontSize[0].toFixed(2)}x`}
                      data-testid="slider-font-size"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="line-spacing" className="text-xs">
                      Line Spacing: {lineSpacing[0].toFixed(1)}x
                    </Label>
                    <Slider
                      id="line-spacing"
                      min={1.3}
                      max={2.2}
                      step={0.1}
                      value={lineSpacing}
                      onValueChange={setLineSpacing}
                      aria-valuetext={`Line spacing: ${lineSpacing[0].toFixed(1)}x`}
                      data-testid="slider-line-spacing"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="tts-speed" className="text-xs">
                      Speech Speed: {ttsSpeed[0].toFixed(2)}x
                    </Label>
                    <Slider
                      id="tts-speed"
                      min={0.5}
                      max={2.0}
                      step={0.25}
                      value={ttsSpeed}
                      onValueChange={setTtsSpeed}
                      aria-valuetext={`TTS speed: ${ttsSpeed[0].toFixed(2)}x`}
                      data-testid="slider-tts-speed"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="extended-time" className="text-xs">
                      Extended Exam Time: {extendedTime[0].toFixed(2)}x
                    </Label>
                    <Slider
                      id="extended-time"
                      min={1.0}
                      max={3.0}
                      step={0.25}
                      value={extendedTime}
                      onValueChange={setExtendedTime}
                      aria-valuetext={`Extended time: ${extendedTime[0].toFixed(2)}x`}
                      data-testid="slider-extended-time"
                    />
                  </div>
                </div>

                <div className="divide-y divide-border/60 border-t border-border/60">
                  <div className="flex items-center justify-between py-3 gap-4">
                    <div>
                      <Label htmlFor="contrast-mode" className="text-sm font-medium">High Contrast Mode</Label>
                      <p className="text-xs text-muted-foreground">Enables high-contrast borders and surfaces</p>
                    </div>
                    <Switch
                      id="contrast-mode"
                      checked={contrastMode}
                      onCheckedChange={(checked) => {
                        setContrastMode(checked);
                        if (!checked) setHighContrastTheme("off");
                      }}
                      data-testid="switch-contrast-mode"
                    />
                  </div>

                  <div className="flex items-center justify-between py-3 gap-4">
                    <Label htmlFor="modal-contrast-theme" className="text-sm font-medium">Contrast Theme</Label>
                    <Select
                      value={contrastSelectValue}
                      onValueChange={(v) => handleContrastSelect(v as HighContrastTheme | "black_on_white")}
                    >
                      <SelectTrigger id="modal-contrast-theme" className="w-[180px]" data-testid="select-contrast-theme">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CONTRAST_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center justify-between py-3 gap-4">
                    <div>
                      <Label htmlFor="dyslexia-font-toggle" className="text-sm font-medium">Dyslexia-Friendly Typography</Label>
                      <p className="text-xs text-muted-foreground">Switches to Atkinson Hyperlegible with wider word spacing</p>
                    </div>
                    <Switch
                      id="dyslexia-font-toggle"
                      checked={dyslexiaFont}
                      onCheckedChange={setDyslexiaFont}
                      data-testid="switch-dyslexia-font"
                    />
                  </div>

                  <div className="flex items-center justify-between py-3 gap-4">
                    <div>
                      <Label htmlFor="captions-toggle" className="text-sm font-medium">Lecture Captions</Label>
                      <p className="text-xs text-muted-foreground">Show timestamped captions alongside audio and video</p>
                    </div>
                    <Switch
                      id="captions-toggle"
                      checked={captionsEnabled}
                      onCheckedChange={setCaptionsEnabled}
                      data-testid="switch-captions-enabled"
                    />
                  </div>

                  <div className="flex items-center justify-between py-3 gap-4">
                    <div>
                      <Label htmlFor="braille-toggle" className="text-sm font-medium">Braille BRF Ready</Label>
                      <p className="text-xs text-muted-foreground">Prioritize Grade 1 BRF export and preview in lessons</p>
                    </div>
                    <Switch
                      id="braille-toggle"
                      checked={brailleReady}
                      onCheckedChange={setBrailleReady}
                      data-testid="switch-braille-ready"
                    />
                  </div>

                  <div className="flex items-center justify-between py-3 gap-4">
                    <div>
                      <Label htmlFor="voice-nav-toggle" className="text-sm font-medium">Push-to-Talk Voice Control</Label>
                      <p className="text-xs text-muted-foreground">Navigate lessons hands-free with playback auto-pause</p>
                    </div>
                    <Switch
                      id="voice-nav-toggle"
                      checked={voiceNavigationEnabled}
                      onCheckedChange={setVoiceNavigationEnabled}
                      data-testid="switch-voice-nav"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <p className="text-sm font-medium text-foreground">Assistive hardware (optional)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="screen-reader" className="text-xs">Screen Reader</Label>
                    <Select value={screenReader} onValueChange={setScreenReader}>
                      <SelectTrigger id="screen-reader" data-testid="select-screen-reader">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="nvda">NVDA</SelectItem>
                        <SelectItem value="jaws">JAWS</SelectItem>
                        <SelectItem value="voiceover">VoiceOver</SelectItem>
                        <SelectItem value="talkback">TalkBack</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="braille-display" className="text-xs">Braille Display</Label>
                    <Select value={brailleDisplay} onValueChange={setBrailleDisplay}>
                      <SelectTrigger id="braille-display" data-testid="select-braille-display">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="focus-40">Focus 40</SelectItem>
                        <SelectItem value="focus-80">Focus 80</SelectItem>
                        <SelectItem value="brailliant-bi40">Brailliant BI 40</SelectItem>
                        <SelectItem value="refreshabraille-18">Refreshabraille 18</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="aac-device" className="text-xs">AAC Device</Label>
                    <Select value={aacDeviceModel} onValueChange={setAacDeviceModel}>
                      <SelectTrigger id="aac-device" data-testid="select-aac-device">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="tobii">Tobii Dynavox</SelectItem>
                        <SelectItem value="prc">PRC Accent</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/60">
                  <button
                    type="button"
                    onClick={() => setShowOptionalTags((prev) => !prev)}
                    aria-expanded={showOptionalTags}
                    className="flex w-full items-center justify-between py-2 text-left text-sm font-medium text-foreground"
                  >
                    <span>Optional institute accommodation tags</span>
                    <ChevronDown
                      className={`h-4 w-4 text-muted-foreground transition-transform ${
                        showOptionalTags ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  <p className="text-xs text-muted-foreground">
                    Leave blank unless you want your institute to track formal exam accommodations.
                  </p>
                  {showOptionalTags && (
                    <div
                      className="grid grid-cols-2 gap-2 mt-3"
                      role="group"
                      aria-label="Optional accommodation tags"
                    >
                      {DISABILITIES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={selected.includes(d)}
                          onClick={() => toggleDisability(d)}
                          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                            selected.includes(d)
                              ? "border-primary bg-accent text-foreground"
                              : "border-border bg-card text-foreground hover:bg-secondary/60"
                          }`}
                          data-testid={`option-disability-${d}`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              selected.includes(d)
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border"
                            }`}
                          >
                            {selected.includes(d) && <Check className="h-3 w-3" aria-hidden="true" />}
                          </span>
                          {DISABILITY_LABELS[d]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-4 border-t border-border/60">
              <Button variant="ghost" className="rounded-full" onClick={() => setShowProfileSetup(false)}>
                Cancel
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  disabled={step === 1}
                  data-testid="button-profile-back"
                >
                  Back
                </Button>
                {step < 3 ? (
                  <Button
                    className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-5"
                    onClick={() => setStep((s) => s + 1)}
                    data-testid="button-profile-next"
                  >
                    Next
                  </Button>
                ) : (
                  <Button
                    className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-5"
                    onClick={handleSave}
                    disabled={saving}
                    data-testid="button-profile-save"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                        Saving
                      </>
                    ) : (
                      "Save Profile"
                    )}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
