import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TopBar } from "@/components/top-bar";
import { DisabilityChips, FormatChips } from "@/components/disability-chips";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { OfflinePacksBanner } from "@/components/offline-packs-banner";
import { useOnlineStatus } from "@/lib/offline-store";
import {
  BookOpen,
  Clock,
  ArrowRight,
  AlertTriangle,
  FileText,
  Video,
  Music,
  Presentation,
  Loader2,
  X,
  CheckCircle2,
  Megaphone,
  ChevronRight,
} from "lucide-react";

const typeIcons: Record<string, typeof FileText> = {
  pdf: FileText,
  video: Video,
  audio: Music,
  document: FileText,
  presentation: Presentation,
};

function getDaysUntil(dateString: string): number {
  const now = new Date();
  const date = new Date(dateString);
  return Math.ceil((date.getTime() - now.getTime()) / 86400000);
}

function formatTimeAgo(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

async function fetchStudentDashboard() {
  const token = localStorage.getItem("auth_token");
  const res = await fetch("/api/student/dashboard", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error("Failed to load dashboard data");
  }
  return res.json();
}

export default function StudentDashboard() {
  const { user, setShowProfileSetup } = useAuth();
  const isOnline = useOnlineStatus();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["student-dashboard"],
    queryFn: fetchStudentDashboard,
    enabled: !!user && isOnline,
    retry: isOnline ? 1 : false,
  });

  const [showHint, setShowHint] = useState(() => {
    return localStorage.getItem("student_onboarding_dismissed") !== "true";
  });

  const dismissHint = () => {
    localStorage.setItem("student_onboarding_dismissed", "true");
    setShowHint(false);
  };

  const enrolled = data?.courses ?? [];
  const recentContent = data?.recentContent ?? [];
  const upcomingAssessments = data?.upcomingAssessments ?? [];
  const recentAnnouncements = data?.announcements ?? [];

  const activeModules: string[] = [];
  if (user?.disabilities?.some((d: string) => ["blind", "low_vision"].includes(d))) activeModules.push("Visual");
  if (user?.disabilities?.some((d: string) => ["deaf", "hard_of_hearing"].includes(d))) activeModules.push("Auditory");
  if (user?.disabilities?.some((d: string) => ["mute", "speech_impaired"].includes(d))) activeModules.push("Communication");
  if (user?.disabilities?.some((d: string) => ["adhd", "dyslexia", "autism", "cognitive"].includes(d))) activeModules.push("Cognitive");
  if ((user?.disabilities?.length ?? 0) > 0) activeModules.push("Navigation");

  const firstName = user?.name?.split(" ")[0] || "Student";
  const avgProgress = enrolled.length
    ? Math.round(enrolled.reduce((acc: number, c: any) => acc + (c.progress ?? 0), 0) / enrolled.length)
    : 0;

  if (isLoading && isOnline) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Dashboard" breadcrumb="Loading..." />
        <main id="main-content" className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-medium">Loading your workspace…</p>
          </div>
        </main>
      </div>
    );
  }

  if (error || !isOnline) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Dashboard" breadcrumb={!isOnline ? "Offline Mode" : ""} />
        <main id="main-content" className="flex-1 overflow-auto p-6">
          <div className="mx-auto max-w-[960px] space-y-6">
            <OfflinePacksBanner />
            <div className="max-w-md rounded-2xl border border-border bg-card p-6 space-y-3">
              <p className="font-serif text-lg text-foreground">
                {!isOnline ? "Live course feed paused offline" : "Could not load dashboard data"}
              </p>
              <p className="text-sm text-muted-foreground">
                {!isOnline
                  ? "Open any saved chapter above to keep studying. Reconnect to sync new assignments and announcements."
                  : (error as Error)?.message}
              </p>
              {isOnline && (
                <Button
                  type="button"
                  onClick={() => refetch()}
                  className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-5 min-h-11 text-xs font-medium"
                  data-testid="button-retry-dashboard"
                >
                  Try Again
                </Button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar
        title="Dashboard"
        breadcrumb={`${user?.program ?? ""} > Year ${user?.year ?? ""} > Div ${user?.division ?? ""} > Spring 2026`}
      />

      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1320px] space-y-8">
          {/* Workspace Header + Hairline Summary Stats */}
          <section
            aria-label="Term overview"
            className="flex flex-col gap-6 pb-6 border-b border-border lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium tracking-wide text-accent-ink uppercase">
                Spring 2026 · {user?.program || "Program"} · Year {user?.year ?? "—"} · Div {user?.division ?? "—"}
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                Welcome back, {firstName}
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground max-w-xl">
                Open any course material in your preferred format—audio, simplified text, high-contrast PDF, or 40-cell Braille.
              </p>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 shrink-0">
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Courses</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {enrolled.length}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Avg progress</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {avgProgress}%
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Assessments</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {upcomingAssessments.length}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Active modules</dt>
                <dd className="font-serif text-2xl font-normal text-accent-ink tabular-nums mt-0.5">
                  {activeModules.length}
                </dd>
              </div>
            </dl>
          </section>

          {/* Onboarding Guide */}
          {showHint && (
            <section
              aria-label="Getting started with AccessEd"
              className="rounded-2xl border border-border bg-secondary p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-3 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs font-medium text-accent-ink whitespace-nowrap">Quick Start</span>
                    <span className="h-1 w-1 rounded-full bg-primary shrink-0" aria-hidden="true" />
                    <h2 className="font-serif text-lg font-normal text-foreground">
                      Welcome to AccessEd
                    </h2>
                  </div>
                  <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm text-foreground">
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">01 · Format</span>
                      Open any material and pick your preferred output format.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">02 · Outputs</span>
                      Switch across audio, simplified text, high-contrast PDF, and Braille.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">03 · Audio</span>
                      Play neural TTS aloud with adjustable playback speed.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">04 · Sync</span>
                      Your reading position and preferences save automatically.
                    </li>
                  </ol>
                </div>
                <button
                  type="button"
                  onClick={dismissHint}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground hover:bg-background transition-colors"
                  aria-label="Dismiss hint"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* Main Asymmetric Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Primary Column (8 cols): Courses & Recent Materials */}
            <div className="lg:col-span-8 space-y-10">
              <section aria-labelledby="my-courses-heading">
                <div className="flex items-end justify-between gap-4 mb-5">
                  <div>
                    <p className="font-mono text-xs text-accent-ink mb-1">Enrolled Offerings</p>
                    <h2
                      id="my-courses-heading"
                      className="font-serif text-2xl font-normal tracking-tight text-foreground"
                    >
                      My Courses This Term
                    </h2>
                  </div>
                  <Link href="/student/courses">
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full border-border bg-card px-4 min-h-11 text-xs font-medium text-foreground hover:bg-secondary gap-1.5"
                      data-testid="link-view-all-courses"
                    >
                      View All <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>

                {!enrolled || enrolled.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card py-12 px-6 gap-3 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-accent-ink">
                      <BookOpen className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-serif text-base text-foreground">No courses yet</p>
                      <p className="text-sm text-muted-foreground">
                        You have not been enrolled in any courses for this term.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {enrolled.map((co: any) => (
                      <Link key={co.id} href={`/student/courses/${co.id}`}>
                        <article
                          className="group h-full flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary"
                          aria-label={`${co.course?.code} ${co.course?.name}, Spring 2026, Division ${(co.divisions || []).join(", ")}`}
                          data-testid={`card-course-${co.id}`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="inline-flex items-center rounded-md bg-secondary px-2.5 py-0.5 font-mono text-xs font-medium text-accent-ink">
                                {co.course?.code}
                              </span>
                              <span className="font-mono text-xs font-medium text-muted-foreground">
                                {co.enrollmentType === "admin_assigned" ? "Core" : "Elective"}
                              </span>
                            </div>

                            <h3 className="mt-3 text-base font-medium leading-snug text-foreground group-hover:text-primary transition-colors">
                              {co.course?.name}
                            </h3>

                            <p className="mt-1.5 font-mono text-xs text-muted-foreground">
                              Div {(co.divisions || []).join(", ")}
                              {co.teachers?.[0]?.name ? ` · ${co.teachers[0].name}` : ""}
                            </p>
                          </div>

                          <div className="mt-5 pt-3 border-t border-border/60 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-muted-foreground">Completion</span>
                              <span className="font-mono font-medium text-foreground tabular-nums">
                                {co.progress ?? 0}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-primary transition-all duration-300"
                                style={{ width: `${co.progress ?? 0}%` }}
                              />
                            </div>
                          </div>
                        </article>
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section aria-labelledby="new-content-heading">
                <div className="mb-5">
                  <p className="font-mono text-xs text-accent-ink mb-1">Latest Uploads</p>
                  <h2
                    id="new-content-heading"
                    className="font-serif text-2xl font-normal tracking-tight text-foreground"
                  >
                    New Content
                  </h2>
                </div>

                {!recentContent || recentContent.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card py-10 px-6 gap-3 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-accent-ink">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-serif text-base text-foreground">No recent content</p>
                      <p className="text-sm text-muted-foreground">
                        Course materials published by your teachers will appear here.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-border bg-card divide-y divide-border/60 overflow-hidden">
                    {recentContent.map((ci: any) => {
                      const Icon = typeIcons[ci.type] || FileText;
                      const co = enrolled.find((c: any) => c.id === ci.courseOfferingId);
                      return (
                        <Link key={ci.id} href={`/student/content/${ci.id}`}>
                          <div
                            className="flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-4 hover:bg-background transition-colors"
                            data-testid={`row-content-${ci.id}`}
                          >
                            <div className="flex items-center gap-3.5 flex-1 min-w-0">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-accent-ink">
                                <Icon className="h-4 w-4" aria-hidden="true" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-foreground truncate">{ci.title}</p>
                                <p className="font-mono text-xs text-muted-foreground mt-0.5">
                                  {co?.course?.code ?? "Course"} · {formatTimeAgo(ci.updatedAt || ci.createdAt)}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 pl-12 sm:pl-0 shrink-0">
                              <FormatChips
                                formats={ci.formats || []}
                                statuses={ci.formatStatuses || {}}
                                size="small"
                              />
                              <ChevronRight className="h-4 w-4 text-muted-foreground hidden sm:block" aria-hidden="true" />
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Secondary Rail (4 cols): Profile, Assessments, Announcements */}
            <aside className="lg:col-span-4 space-y-6">
              {/* Accessibility Profile on dark slate ground (.ground-inverse) */}
              <section
                aria-labelledby="accessibility-heading"
                className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-surface-inverse-accent">Personal Defaults</p>
                    <h2 id="accessibility-heading" className="font-serif text-lg font-normal text-surface-inverse-foreground mt-0.5">
                      Accessibility Profile
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowProfileSetup(true)}
                    className="inline-flex min-h-11 items-center rounded-full px-3.5 font-mono text-xs text-surface-inverse-accent hover:bg-white/10 transition-colors"
                  >
                    Configure
                  </button>
                </div>

                <div>
                  <p className="font-mono text-xs text-surface-inverse-muted mb-2">Active Modules</p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeModules.length > 0 ? (
                      activeModules.map((m) => (
                        <Badge
                          key={m}
                          variant="secondary"
                          className="no-default-active-elevate rounded-full border border-white/10 bg-surface-inverse-card text-surface-inverse-foreground px-2.5 py-0.5 text-xs font-normal"
                          data-testid={`chip-module-${m.toLowerCase()}`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-surface-inverse-accent mr-1.5" aria-hidden="true" />
                          {m}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-surface-inverse-muted">Standard defaults active</span>
                    )}
                  </div>
                </div>

                {(user?.disabilities?.length ?? 0) > 0 && (
                  <div className="pt-1">
                    <DisabilityChips disabilities={user?.disabilities ?? []} size="small" />
                  </div>
                )}

                <Link href="/profile" className="block pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary text-xs font-medium min-h-11"
                    data-testid="link-edit-profile"
                  >
                    Edit Profile
                  </Button>
                </Link>
              </section>

              {/* Upcoming Assessments */}
              <section
                aria-labelledby="assessments-heading"
                className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-accent-ink">Schedule</p>
                    <h2 id="assessments-heading" className="font-serif text-lg font-normal text-foreground mt-0.5">
                      Upcoming Assessments
                    </h2>
                  </div>
                  <Link
                    href="/student/assessments"
                    className="inline-flex min-h-11 items-center rounded-full px-3 font-mono text-xs text-accent-ink hover:bg-secondary transition-colors"
                  >
                    All exams
                  </Link>
                </div>

                {!upcomingAssessments || upcomingAssessments.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl bg-background py-8 px-4 gap-2 text-center">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-accent-ink">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-medium text-foreground">All clear</p>
                    <p className="text-xs text-muted-foreground">No upcoming assessments right now.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/60">
                    {upcomingAssessments.map((a: any) => {
                      const co = enrolled.find((c: any) => c.id === a.courseOfferingId);
                      const days = getDaysUntil(a.dueDate);
                      const urgent = days <= 2;
                      return (
                        <Link key={a.id} href={`/student/assessments/${a.id}`}>
                          <div
                            className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 hover:text-primary transition-colors"
                            data-testid={`row-assessment-${a.id}`}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">{a.title}</p>
                              <p className="font-mono text-xs text-muted-foreground mt-0.5">{co?.course?.code ?? ""}</p>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs shrink-0 ${
                                urgent
                                  ? "border-red-700/30 bg-red-50 text-red-900 dark:border-red-400/35 dark:bg-red-950/60 dark:text-red-200"
                                  : "border-border bg-background text-muted-foreground"
                              }`}
                            >
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {days <= 0 ? "Due today" : `${days}d left`}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Announcements */}
              <section
                aria-labelledby="announcements-heading"
                className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-4"
              >
                <div>
                  <p className="font-mono text-xs text-accent-ink">Notice Board</p>
                  <h2 id="announcements-heading" className="font-serif text-lg font-normal text-foreground mt-0.5">
                    Announcements
                  </h2>
                </div>

                {!recentAnnouncements || recentAnnouncements.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl bg-background py-8 px-4 gap-2 text-center">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-accent-ink">
                      <Megaphone className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-medium text-foreground">No announcements</p>
                    <p className="text-xs text-muted-foreground">Teachers have not posted updates yet.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/60">
                    {recentAnnouncements.map((a: any) => (
                      <div
                        key={a.id}
                        className="py-3 first:pt-1 last:pb-1 text-sm"
                        role={a.urgent ? "alert" : "status"}
                        data-testid={`row-announcement-${a.id}`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2 min-w-0">
                            {a.urgent && (
                              <AlertTriangle className="h-4 w-4 text-amber-800 dark:text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-xs text-foreground leading-snug">{a.title}</p>
                              <p className="font-mono text-xs text-muted-foreground mt-1">
                                {a.senderName} · {formatTimeAgo(a.publishedAt || a.createdAt)}
                              </p>
                            </div>
                          </div>
                          {a.urgent && (
                            <span className="inline-flex items-center rounded-full border border-amber-700/30 bg-amber-50 px-2 py-0.5 font-mono text-xs text-amber-900 dark:border-amber-400/35 dark:bg-amber-950/60 dark:text-amber-200 shrink-0">
                              Urgent
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <Link href="/announcements" className="block pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full rounded-full border-border bg-card text-xs font-medium text-foreground hover:bg-secondary min-h-11"
                    data-testid="link-view-announcements"
                  >
                    View All Announcements
                  </Button>
                </Link>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}
