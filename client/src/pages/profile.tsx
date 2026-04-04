import { useState } from "react";
import { Link } from "wouter";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DisabilityChips } from "@/components/disability-chips";
import { LiveReadingPreview } from "@/components/accessibility/live-reading-preview";
import { useAuth } from "@/lib/auth-context";
import { useAccessibility } from "@/lib/accessibility-context";
import { useToast } from "@/hooks/use-toast";
import {
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
  type BilingualDisplayMode,
  type HighContrastTheme,
  type ReadingDepthMode,
  type SupportedLanguage,
} from "@shared/lessonContract";
import { ArrowLeft, Loader2, Minus, Plus, RotateCcw, SlidersHorizontal, ShieldCheck } from "lucide-react";

export default function ProfilePage() {
  const { user, role, updateLocalUser, setShowProfileSetup } = useAuth();
  const { preferences, updatePreferences, resetPreferences } = useAccessibility();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const dashboardHref =
    role === "admin"
      ? "/admin/dashboard"
      : role === "teacher"
        ? "/teacher/dashboard"
        : "/student/dashboard";

  const roleLabel =
    role === "admin" ? "Administrator" : role === "teacher" ? "Faculty" : "Student";

  const scalePercent = Math.round(preferences.fontSize * 100);

  const contrastSelectValue: HighContrastTheme | "black_on_white" =
    preferences.highContrastTheme !== "off"
      ? preferences.highContrastTheme
      : preferences.contrastMode
        ? "black_on_white"
        : "off";

  async function saveToAccount() {
    if (!user || saving) return;
    setSaving(true);
    try {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/users/${user.id}/accessibility-profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          disabilities: user.disabilities ?? [],
          preferences,
          activeModules: [],
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Could not save preferences.");
      }
      const updated = await res.json();
      if (updated?.id) updateLocalUser(updated);
      toast({
        title: "Preferences saved",
        description: "Your modular reading and language layers synced to your account.",
      });
    } catch (error: any) {
      toast({
        title: "Save failed",
        description: error.message || "Try again in a moment.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Profile & Preferences" breadcrumb="Account Settings" />

      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1040px] space-y-8">
          <div className="flex flex-col gap-4 pb-6 border-b border-border sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2">
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                {user?.name ?? "Your Profile"}
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground">
                {roleLabel} account · {user?.email ?? ""}
              </p>
            </div>
            <Link href={dashboardHref}>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full border-border bg-card px-4 min-h-10 text-xs font-medium text-foreground hover:bg-secondary gap-1.5"
                data-testid="link-back-dashboard"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Dashboard
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              <section
                aria-labelledby="account-details-heading"
                className="rounded-2xl border border-border bg-card p-6 space-y-5"
              >
                <div>
                  <h2 id="account-details-heading" className="font-serif text-xl font-normal text-foreground">
                    Account Details
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Institute directory details and academic placement
                  </p>
                </div>

                <dl className="divide-y divide-border/60 text-sm">
                  <div className="flex items-center justify-between py-2.5 gap-3">
                    <dt className="font-mono text-xs text-muted-foreground">Role</dt>
                    <dd className="font-medium text-foreground capitalize">{role}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5 gap-3">
                    <dt className="font-mono text-xs text-muted-foreground">Email</dt>
                    <dd className="text-foreground truncate">{user?.email ?? "—"}</dd>
                  </div>
                  {user?.program && (
                    <div className="flex items-center justify-between py-2.5 gap-3">
                      <dt className="font-mono text-xs text-muted-foreground">Program</dt>
                      <dd className="text-foreground">{user.program}</dd>
                    </div>
                  )}
                  {user?.year != null && (
                    <div className="flex items-center justify-between py-2.5 gap-3">
                      <dt className="font-mono text-xs text-muted-foreground">Cohort</dt>
                      <dd className="text-foreground">
                        Year {user.year}
                        {user?.division ? ` · Div ${user.division}` : ""}
                      </dd>
                    </div>
                  )}
                </dl>

                {(user?.disabilities?.length ?? 0) > 0 && (
                  <div className="pt-2 space-y-2">
                    <p className="font-mono text-xs text-muted-foreground">Optional accommodation tags</p>
                    <DisabilityChips disabilities={user?.disabilities ?? []} />
                  </div>
                )}

                {role === "student" && (
                  <Button
                    type="button"
                    onClick={() => setShowProfileSetup(true)}
                    className="w-full rounded-full bg-primary hover:bg-primary/90 text-primary-foreground min-h-11 text-sm font-medium gap-2"
                    data-testid="button-open-accessibility-wizard"
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                    Open Setup Wizard
                  </Button>
                )}
              </section>

              <section
                aria-labelledby="study-layers-heading"
                className="rounded-2xl border border-border bg-card p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 id="study-layers-heading" className="font-serif text-xl font-normal text-foreground">
                      Language & Modular Study Layers
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      Combine bilingual reading, simplified text, typography, captions, Braille, and voice navigation.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="rounded-full text-xs shrink-0"
                    onClick={resetPreferences}
                  >
                    Reset Defaults
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-primary-lang" className="text-xs">Study Language</Label>
                    <Select
                      value={preferences.primaryLanguage}
                      onValueChange={(v) => updatePreferences({ primaryLanguage: v as SupportedLanguage })}
                    >
                      <SelectTrigger id="profile-primary-lang">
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
                    <Label htmlFor="profile-bilingual-mode" className="text-xs">Layout Mode</Label>
                    <Select
                      value={preferences.bilingualMode}
                      onValueChange={(v) => updatePreferences({ bilingualMode: v as BilingualDisplayMode })}
                    >
                      <SelectTrigger id="profile-bilingual-mode">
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
                    <Label htmlFor="profile-reading-depth" className="text-xs">Reading Depth</Label>
                    <Select
                      value={preferences.readingDepth}
                      onValueChange={(v) => updatePreferences({ readingDepth: v as ReadingDepthMode })}
                    >
                      <SelectTrigger id="profile-reading-depth">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="original">Standard text</SelectItem>
                        <SelectItem value="simplified">Simplified notes</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="divide-y divide-border/60 border-t border-border/60">
                  <div className="flex items-center justify-between py-3 gap-4">
                    <Label htmlFor="profile-dyslexia" className="text-sm font-medium">
                      Dyslexia-Friendly Typography
                    </Label>
                    <Switch
                      id="profile-dyslexia"
                      checked={preferences.dyslexiaFont}
                      onCheckedChange={(checked) =>
                        updatePreferences({
                          dyslexiaFont: checked,
                          lineSpacing: checked ? Math.max(1.9, preferences.lineSpacing) : 1.6,
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between py-3 gap-4">
                    <Label htmlFor="profile-captions" className="text-sm font-medium">
                      Lecture Captions
                    </Label>
                    <Switch
                      id="profile-captions"
                      checked={preferences.captionsEnabled}
                      onCheckedChange={(checked) => updatePreferences({ captionsEnabled: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3 gap-4">
                    <Label htmlFor="profile-braille" className="text-sm font-medium">
                      Braille BRF Ready
                    </Label>
                    <Switch
                      id="profile-braille"
                      checked={preferences.brailleReady}
                      onCheckedChange={(checked) => updatePreferences({ brailleReady: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between py-3 gap-4">
                    <Label htmlFor="profile-voice-nav" className="text-sm font-medium">
                      Push-to-Talk Voice Control
                    </Label>
                    <Switch
                      id="profile-voice-nav"
                      checked={preferences.voiceNavigationEnabled}
                      onCheckedChange={(checked) =>
                        updatePreferences({ voiceNavigationEnabled: checked, voiceEnabled: checked })
                      }
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={saveToAccount}
                  disabled={saving}
                  className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground min-h-10 px-6 text-sm"
                  data-testid="button-save-account-prefs"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                      Saving
                    </>
                  ) : (
                    "Save Preferences"
                  )}
                </Button>
              </section>
            </div>

            <section
              aria-labelledby="display-prefs-heading"
              className="lg:col-span-5 rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="display-prefs-heading" className="font-serif text-xl font-normal text-surface-inverse-foreground">
                    Display & Contrast
                  </h2>
                  <p className="text-xs text-surface-inverse-muted mt-1">
                    Instant local reading scale and WCAG AAA contrast themes
                  </p>
                </div>
                <ShieldCheck className="h-5 w-5 text-surface-inverse-accent shrink-0" aria-hidden="true" />
              </div>

              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-surface-inverse-foreground">Text Scale</span>
                  <span className="font-mono text-xs text-surface-inverse-accent tabular-nums">
                    {scalePercent}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      updatePreferences({ fontSize: Math.max(0.85, Number((preferences.fontSize - 0.1).toFixed(2))) })
                    }
                    className="h-11 flex-1 rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary gap-1.5 text-xs font-medium"
                    aria-label="Decrease text size"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" /> Smaller
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      updatePreferences({ fontSize: Math.min(1.6, Number((preferences.fontSize + 0.1).toFixed(2))) })
                    }
                    className="h-11 flex-1 rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary gap-1.5 text-xs font-medium"
                    aria-label="Increase text size"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Larger
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => updatePreferences({ fontSize: 1 })}
                    className="h-11 w-11 rounded-full border-white/20 bg-transparent text-surface-inverse-foreground hover:bg-white/10"
                    aria-label="Reset text size to 100%"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <Label htmlFor="profile-high-contrast" className="text-sm font-medium text-surface-inverse-foreground">
                      High Contrast Mode
                    </Label>
                    <p className="text-xs text-surface-inverse-muted">
                      Enforce high-contrast borders and surfaces
                    </p>
                  </div>
                  <Switch
                    id="profile-high-contrast"
                    checked={preferences.contrastMode}
                    onCheckedChange={(checked) =>
                      updatePreferences({
                        contrastMode: checked,
                        ...(checked ? {} : { highContrastTheme: "off" }),
                      })
                    }
                    data-testid="switch-high-contrast"
                  />
                </div>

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
                  <SelectTrigger className="bg-surface-inverse border-white/20 text-surface-inverse-foreground">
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

              <LiveReadingPreview
                compact
                primaryLanguage={preferences.primaryLanguage}
                bilingualMode={preferences.bilingualMode}
                readingDepth={preferences.readingDepth}
                dyslexiaFont={preferences.dyslexiaFont}
                lineSpacing={preferences.lineSpacing}
                captionsEnabled={preferences.captionsEnabled}
                brailleReady={preferences.brailleReady}
              />
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
