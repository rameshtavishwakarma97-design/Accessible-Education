import { fetchWithAuth } from "@/lib/queryClient";
import { TopBar } from "@/components/top-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@tanstack/react-query";
import {
  SUPPORTED_LANGUAGES,
  type PilotMetricsSummary,
  type SupportedLanguage,
} from "@shared/lessonContract";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { Loader2, ShieldCheck } from "lucide-react";

// Theme chart palette: Clinical Teal, Deep Slate, Muted Slate, Cyan-Teal, Deep Teal Ink
const CHART_COLORS = ["#0d7480", "#1f3038", "#48565d", "#7ccbd4", "#095760"];

function formatSeconds(sec: number): string {
  if (!sec || sec <= 0) return "—";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export default function AdminAnalytics() {
  const { user } = useAuth();

  const {
    data: statsData,
    isLoading: statsLoading,
    isError: statsError,
    refetch: refetchStats,
  } = useQuery({
    queryKey: ["admin-dashboard-stats"],
    queryFn: () => fetchWithAuth("/api/admin/dashboard/stats"),
    enabled: !!user,
  });

  const {
    data: pilotData,
    isLoading: pilotLoading,
    refetch: refetchPilot,
  } = useQuery<PilotMetricsSummary>({
    queryKey: ["pilot-metrics"],
    queryFn: () => fetchWithAuth("/api/pilot/metrics"),
    enabled: !!user,
  });

  if (statsLoading || pilotLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Analytics" breadcrumb="Institute Telemetry" />
        <main className="flex-1 flex items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-sm">Loading analytics...</span>
        </main>
      </div>
    );
  }

  if (statsError) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Analytics" breadcrumb="Institute Telemetry" />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <p className="text-sm font-medium text-destructive">Could not load analytics</p>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                refetchStats();
                refetchPilot();
              }}
            >
              Retry Analytics
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const adminStats = statsData || {};
  const pilot: PilotMetricsSummary = pilotData || {
    totalPublishedLessons: 0,
    totalApprovedAdaptations: 0,
    languagesCovered: [],
    totalFidelityFlagsCaught: 0,
    totalFidelityFlagsResolved: 0,
    averageTeacherReviewSec: 0,
    averageEstimatedCostUsd: 0,
    totalExamCoachAttempts: 0,
    averageConceptualScore: 0,
    averageEnglishReadinessScore: 0,
    attemptsByLanguage: {},
  };

  const monthlyConversions = Array.isArray(adminStats.monthlyConversions)
    ? adminStats.monthlyConversions
    : [];
  const formatUsage = Array.isArray(adminStats.formatUsage)
    ? adminStats.formatUsage
    : [];

  const languageAttemptSeries = Object.entries(pilot.attemptsByLanguage || {}).map(
    ([code, count]) => ({
      name:
        SUPPORTED_LANGUAGES[code as SupportedLanguage]?.name ||
        code.toUpperCase(),
      attempts: count,
    })
  );

  const hasCoachScores = pilot.totalExamCoachAttempts > 0;
  const coachScoreComparison = [
    { metric: "Concept Accuracy", score: pilot.averageConceptualScore },
    { metric: "English Exam Readiness", score: pilot.averageEnglishReadinessScore },
  ];

  const flagCatchResolutionRate =
    pilot.totalFidelityFlagsCaught > 0
      ? Math.round((pilot.totalFidelityFlagsResolved / pilot.totalFidelityFlagsCaught) * 100)
      : 0;

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Analytics" breadcrumb="Pilot & Governance Telemetry" />
      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1360px] space-y-8">
          <header className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-border">
            <div className="space-y-1.5">
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                Institutional & Pilot Telemetry
              </h1>
              <p className="text-sm text-muted-foreground max-w-[68ch]">
                Live database metrics tracking bilingual adaptation readiness, fidelity audit catches,
                faculty review duration, unit conversion cost, and active-recall exam mastery.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full min-h-10 px-4 text-xs bg-card"
              onClick={() => {
                refetchStats();
                refetchPilot();
              }}
            >
              Refresh Metrics
            </Button>
          </header>

          {/* Single Dark Anchor Strip — Responsible AI & Unit Economics */}
          <section
            aria-labelledby="pilot-governance-heading"
            className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-6 space-y-5"
            data-testid="pilot-governance-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 id="pilot-governance-heading" className="font-serif text-xl font-normal">
                  Multilingual Pilot & Responsible AI Summary
                </h2>
                <p className="text-xs text-surface-inverse-muted">
                  Measured directly from Postgres across approved lessons, review logs, and exam coach sessions
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-surface-inverse-accent" aria-hidden="true" />
                <span className="font-mono text-xs text-surface-inverse-accent">
                  {pilot.languagesCovered.length} language{pilot.languagesCovered.length === 1 ? "" : "s"} active
                </span>
              </div>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Published Lessons</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums">
                  {pilot.totalPublishedLessons}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Approved Packs</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums text-surface-inverse-accent">
                  {pilot.totalApprovedAdaptations}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Fidelity Flags</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums">
                  {pilot.totalFidelityFlagsResolved}/{pilot.totalFidelityFlagsCaught}
                </dd>
                <p className="font-mono text-xs text-surface-inverse-muted">
                  {pilot.totalFidelityFlagsCaught > 0 ? `${flagCatchResolutionRate}% resolved` : "No flags yet"}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Avg Review Time</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums">
                  {formatSeconds(pilot.averageTeacherReviewSec)}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Est. Cost / Chapter</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums">
                  ${pilot.averageEstimatedCostUsd.toFixed(3)}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-surface-inverse-card p-4 space-y-1">
                <dt className="font-mono text-xs text-surface-inverse-muted">Coach Attempts</dt>
                <dd className="font-serif text-3xl font-normal tabular-nums text-surface-inverse-accent">
                  {pilot.totalExamCoachAttempts}
                </dd>
              </div>
            </dl>

            {pilot.languagesCovered.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="font-mono text-xs text-surface-inverse-muted">Active languages:</span>
                {pilot.languagesCovered.map((code) => (
                  <Badge
                    key={code}
                    variant="outline"
                    className="border-white/20 bg-surface-inverse-card text-surface-inverse-foreground text-xs font-mono"
                  >
                    {SUPPORTED_LANGUAGES[code]?.name || code} ({SUPPORTED_LANGUAGES[code]?.nativeName || code})
                  </Badge>
                ))}
              </div>
            )}
          </section>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-serif text-xl font-normal text-foreground">
                  Exam Coach Scores (%)
                </h2>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  n = {pilot.totalExamCoachAttempts}
                </span>
              </div>
              {hasCoachScores ? (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={coachScoreComparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#d7dfe3" />
                    <XAxis dataKey="metric" tick={{ fontSize: 12, fill: "#48565d" }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#48565d" }} />
                    <Tooltip />
                    <Bar dataKey="score" fill="#0d7480" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[240px] flex items-center justify-center rounded-xl bg-secondary/40 text-sm text-muted-foreground text-center px-6">
                  No active-recall attempts recorded yet. Scores appear automatically after students practice in Exam Coach.
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-serif text-xl font-normal text-foreground">
                  Practice Sessions by Language
                </h2>
                <span className="font-mono text-xs text-muted-foreground">Live distribution</span>
              </div>
              {languageAttemptSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={languageAttemptSeries}
                      dataKey="attempts"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={86}
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {languageAttemptSeries.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[240px] flex items-center justify-center rounded-xl bg-secondary/40 text-sm text-muted-foreground text-center px-6">
                  Language usage will populate as regional-medium students answer exam coach prompts.
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-serif text-xl font-normal text-foreground">
                  Monthly Content & Enrollment Activity
                </h2>
                <span className="font-mono text-xs text-muted-foreground">Last 6 months</span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={monthlyConversions}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#d7dfe3" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#48565d" }} />
                  <YAxis tick={{ fontSize: 12, fill: "#48565d" }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="conversions" name="Uploaded Lessons" fill="#0d7480" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="students" name="New Students" fill="#1f3038" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </section>

            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-serif text-xl font-normal text-foreground">
                  Converted Formats Ready (Lessons)
                </h2>
                <span className="font-mono text-xs text-muted-foreground">
                  Coverage {adminStats.accessibilityCoverage ?? 0}%
                </span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={formatUsage} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#d7dfe3" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: "#48565d" }} />
                  <YAxis type="category" dataKey="format" tick={{ fontSize: 12, fill: "#48565d" }} width={104} />
                  <Tooltip />
                  <Bar dataKey="usage" name="Ready Lessons" fill="#095760" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
