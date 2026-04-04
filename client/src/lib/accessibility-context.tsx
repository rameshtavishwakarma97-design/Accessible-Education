import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useAuth } from "./auth-context";
import {
  ACCESSIBILITY_PRESETS,
  DEFAULT_MODULAR_PREFERENCES,
  SUPPORTED_LANGUAGE_CODES,
  type AccessibilityPresetId,
  type BilingualDisplayMode,
  type HighContrastTheme,
  type ModularUserPreferences,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";

export type ReadingPreferences = Required<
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
> & {
  screenReader?: string;
  brailleDisplay?: string;
  aacDeviceModel?: string;
};

const defaults: ReadingPreferences = {
  ...DEFAULT_MODULAR_PREFERENCES,
  screenReader: "",
  brailleDisplay: "",
  aacDeviceModel: "",
};

const prefix = "accessed-reading:";
const BILINGUAL_MODES: BilingualDisplayMode[] = ["single", "side_by_side", "inline_terms"];
const READING_DEPTHS: ReadingDepthMode[] = ["original", "simplified"];
const CONTRAST_THEMES: HighContrastTheme[] = ["off", "dark_high_contrast", "yellow_on_black"];
const PRESET_IDS: AccessibilityPresetId[] = [
  "custom",
  "bilingual_study",
  "screen_reader",
  "dyslexia_adhd",
  "low_vision",
  "hearing_support",
  "motor_voice",
];

function isLang(v: unknown): v is SupportedLanguage {
  return typeof v === "string" && (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(v);
}

function sanitize(value: any): Partial<ReadingPreferences> {
  if (!value || typeof value !== "object") return {};
  const out: Partial<ReadingPreferences> = {};

  if (typeof value.fontSize === "number" && Number.isFinite(value.fontSize)) {
    out.fontSize = Math.min(3, Math.max(0.75, value.fontSize));
  }
  if (typeof value.ttsSpeed === "number" && Number.isFinite(value.ttsSpeed)) {
    out.ttsSpeed = Math.min(2.5, Math.max(0.5, value.ttsSpeed));
  }
  if (typeof value.extendedTimeMultiplier === "number" && Number.isFinite(value.extendedTimeMultiplier)) {
    out.extendedTimeMultiplier = Math.min(3.0, Math.max(1.0, value.extendedTimeMultiplier));
  }
  if (typeof value.lineSpacing === "number" && Number.isFinite(value.lineSpacing)) {
    out.lineSpacing = Math.min(2.4, Math.max(1.2, value.lineSpacing));
  }
  if (typeof value.contrastMode === "boolean") out.contrastMode = value.contrastMode;
  if (typeof value.dyslexiaFont === "boolean") out.dyslexiaFont = value.dyslexiaFont;
  if (typeof value.captionsEnabled === "boolean") out.captionsEnabled = value.captionsEnabled;
  if (typeof value.brailleReady === "boolean") out.brailleReady = value.brailleReady;
  if (typeof value.voiceNavigationEnabled === "boolean") {
    out.voiceNavigationEnabled = value.voiceNavigationEnabled;
    out.voiceEnabled = value.voiceNavigationEnabled;
  }
  if (typeof value.voiceEnabled === "boolean" && out.voiceNavigationEnabled === undefined) {
    out.voiceEnabled = value.voiceEnabled;
  }
  if (typeof value.offlineAutoDownload === "boolean") out.offlineAutoDownload = value.offlineAutoDownload;
  if (isLang(value.primaryLanguage)) out.primaryLanguage = value.primaryLanguage;
  if (isLang(value.secondaryLanguage)) out.secondaryLanguage = value.secondaryLanguage;
  if (BILINGUAL_MODES.includes(value.bilingualMode)) out.bilingualMode = value.bilingualMode;
  if (READING_DEPTHS.includes(value.readingDepth)) out.readingDepth = value.readingDepth;
  if (CONTRAST_THEMES.includes(value.highContrastTheme)) out.highContrastTheme = value.highContrastTheme;
  if (PRESET_IDS.includes(value.activePreset)) out.activePreset = value.activePreset;
  if (typeof value.screenReader === "string") out.screenReader = value.screenReader;
  if (typeof value.brailleDisplay === "string") out.brailleDisplay = value.brailleDisplay;
  if (typeof value.aacDeviceModel === "string") out.aacDeviceModel = value.aacDeviceModel;

  return out;
}

function read(key: string): Partial<ReadingPreferences> {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + key) || "{}");
    return sanitize(value);
  } catch {
    return {};
  }
}

function getActiveLayerSummary(prefs: ModularUserPreferences): string[] {
  const layers: string[] = [];
  if (prefs.primaryLanguage && prefs.primaryLanguage !== "en") {
    layers.push(prefs.primaryLanguage.toUpperCase() + (prefs.bilingualMode === "side_by_side" ? " + EN" : ""));
  } else {
    layers.push("English");
  }
  if (prefs.readingDepth === "simplified") layers.push("Simplified");
  if (prefs.dyslexiaFont) layers.push("Dyslexia Spacing");
  if (prefs.highContrastTheme === "yellow_on_black") layers.push("Yellow/Black AAA");
  else if (prefs.highContrastTheme === "dark_high_contrast") layers.push("Dark AAA");
  else if (prefs.contrastMode) layers.push("High Contrast");
  if (prefs.captionsEnabled) layers.push("Captions");
  if (prefs.brailleReady) layers.push("Braille BRF");
  if (prefs.voiceNavigationEnabled || prefs.voiceEnabled) layers.push("Voice Control");
  if (prefs.offlineAutoDownload) layers.push("Offline Pack");
  return layers;
}

const ReadingContext = createContext<{
  preferences: ReadingPreferences;
  updatePreferences: (patch: Partial<ModularUserPreferences>) => void;
  applyPreset: (presetId: AccessibilityPresetId) => void;
  resetPreferences: () => void;
  activeLayers: string[];
  storageError: boolean;
} | null>(null);

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const { user, isHydrated } = useAuth();
  const owner = user?.id || "guest";
  const [state, setState] = useState<{ owner: string; preferences: ReadingPreferences }>({
    owner: "guest",
    preferences: { ...defaults, ...read("guest") },
  });
  const [storageError, setStorageError] = useState(false);

  // Explicit pre-login choices take precedence when signing in. Once consumed,
  // preferences belong to that account, not to the next person on this browser.
  const preferences: ReadingPreferences =
    state.owner === owner
      ? state.preferences
      : {
          ...defaults,
          ...sanitize(user?.preferences),
          ...read(owner),
          ...read("guest"),
        };

  useEffect(() => {
    if (!isHydrated || state.owner === owner) return;
    const next: ReadingPreferences = {
      ...defaults,
      ...sanitize(user?.preferences),
      ...read(owner),
      ...(user ? read("guest") : {}),
    };
    setState({ owner, preferences: next });
    try {
      localStorage.setItem(prefix + owner, JSON.stringify(next));
      if (user) localStorage.removeItem(prefix + "guest");
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [owner, isHydrated, user, state.owner]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${preferences.fontSize * 16}px`;
    root.style.setProperty("--reading-line-height", String(preferences.lineSpacing));

    const theme = preferences.highContrastTheme;
    root.classList.toggle("hc-yellow", theme === "yellow_on_black");
    root.classList.toggle("hc-dark", theme === "dark_high_contrast");
    // Keep existing .high-contrast class when contrastMode is toggled on without overriding yellow/dark AAA
    root.classList.toggle("high-contrast", preferences.contrastMode && theme === "off");
    root.classList.toggle("dyslexia-font", preferences.dyslexiaFont);
    root.dataset.readingDepth = preferences.readingDepth;
    root.dataset.studyLang = preferences.primaryLanguage;
  }, [
    preferences.fontSize,
    preferences.lineSpacing,
    preferences.contrastMode,
    preferences.highContrastTheme,
    preferences.dyslexiaFont,
    preferences.readingDepth,
    preferences.primaryLanguage,
  ]);

  const updatePreferences = useCallback(
    (patch: Partial<ModularUserPreferences>) => {
      setState((prev) => {
        const current: ReadingPreferences =
          prev.owner === owner
            ? prev.preferences
            : {
                ...defaults,
                ...sanitize(user?.preferences),
                ...read(owner),
                ...read("guest"),
              };
        const cleanPatch = sanitize(patch);
        const next: ReadingPreferences = {
          ...current,
          ...cleanPatch,
          ...(patch.activePreset ? { activePreset: patch.activePreset } : { activePreset: "custom" }),
        };
        if (cleanPatch.contrastMode === false && !("highContrastTheme" in cleanPatch)) {
          next.highContrastTheme = "off";
        }
        if (
          cleanPatch.highContrastTheme &&
          cleanPatch.highContrastTheme !== "off" &&
          !("contrastMode" in cleanPatch)
        ) {
          next.contrastMode = true;
        }
        try {
          localStorage.setItem(prefix + owner, JSON.stringify(next));
          setStorageError(false);
        } catch {
          setStorageError(true);
        }
        return { owner, preferences: next };
      });
    },
    [owner, user?.preferences]
  );

  const applyPreset = useCallback(
    (presetId: AccessibilityPresetId) => {
      const preset = ACCESSIBILITY_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      updatePreferences({
        ...preset.patch,
        activePreset: presetId,
      });
    },
    [updatePreferences]
  );

  const resetPreferences = useCallback(() => {
    setState({ owner, preferences: { ...defaults } });
    try {
      localStorage.setItem(prefix + owner, JSON.stringify(defaults));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [owner]);

  const activeLayers = getActiveLayerSummary(preferences);

  return (
    <ReadingContext.Provider
      value={{
        preferences,
        updatePreferences,
        applyPreset,
        resetPreferences,
        activeLayers,
        storageError,
      }}
    >
      {children}
    </ReadingContext.Provider>
  );
}

export function useAccessibility() {
  const context = useContext(ReadingContext);
  if (!context) throw new Error("AccessibilityProvider is required");
  return context;
}
