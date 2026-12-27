import { Link } from "wouter";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/disability-chips";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowRight,
  Users,
  FileText,
  CheckCircle,
  AlertCircle,
  Clock,
  Loader2,
  X,
  GraduationCap,
  FolderOpen,
  ChevronRight,
} from "lucide-react";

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

async function fetchTeacherDashboard() {
  const token = localStorage.getItem("auth_token");
  const res = await fetch("/api/teacher/dashboard", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Failed to load teacher dashboard");
  return res.json();
}

async function fetchMyContent(userId: string) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`/api/content?uploadedBy=${userId}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Failed to load content");
  return res.json();
}

async function fetchConversionJobs() {
  const token = localStorage.getItem("auth_token");
  const res = await fetch("/api/conversions/my-queue", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Failed to load conversions");
  return res.json();
}

export default function TeacherDashboard() {
  const { user } = useAuth();

  const { data: dashData, isLoading: dashLoading, error: dashError, refetch } = useQuery({
    queryKey: ["teacher-dashboard"],
    queryFn: fetchTeacherDashboard,
    enabled: !!user,
  });

  const { data: contentData } = useQuery({
    queryKey: ["teacher-content", user?.id],
    queryFn: () => fetchMyContent(user!.id),
    enabled: !!user?.id,
  });

  const { data: conversionData } = useQuery({
    queryKey: ["teacher-conversions"],
    queryFn: fetchConversionJobs,
    enabled: !!user,
  });

  const [showHint, setShowHint] = useState(() => {
    return localStorage.getItem("teacher_onboarding_dismissed") !== "true";
  });

  const dismissHint = () => {
    localStorage.setItem("teacher_onboarding_dismissed", "true");
    setShowHint(false);
  };

  if (dashLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Teaching Overview" breadcrumb="Loading..." />
        <main id="main-content" className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-medium">Loading teaching workspace…</p>
          </div>
        </main>
      </div>
    );
  }

  if (dashError) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Teaching Overview" breadcrumb="" />
        <main id="main-content" className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-border bg-card p-6 text-center space-y-4">
            <div className="space-y-1.5">
              <p className="font-serif text-lg text-foreground">Could not load dashboard data</p>
              <p className="text-sm text-muted-foreground">{(dashError as Error).message}</p>
            </div>
            <Button
              type="button"
              onClick={() => refetch()}
              className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-5 min-h-11 text-xs font-medium"
              data-testid="button-retry-dashboard"
            >
              Try Again
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const teacherOfferings = dashData?.courses ?? [];
  const allContent: any[] = contentData ?? [];
  const recentContent = allContent.slice(0, 5);

  const conversionQueue: any[] = conversionData ?? [];
  const pendingReviews = conversionQueue.filter((j: any) => j.status === "ready_for_review");
  const inProgress = conversionQueue.filter((j: any) => j.status === "in_progress");
  const brailleCount = pendingReviews.filter((j: any) => j.formatType === "braille").length;
  const simplifiedCount = pendingReviews.filter((j: any) => j.formatType === "simplified").length;

  const firstName =
    user?.name?.replace(/^(Prof\.|Dr\.|Mr\.|Ms\.|Mrs\.)\s+/i, "").split(" ")[0] || "Instructor";
  const totalStudents = teacherOfferings.reduce((acc: number, c: any) => acc + (c.studentCount ?? 0), 0);

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Teaching Overview" breadcrumb="Spring 2026" />

      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1320px] space-y-8">
          {/* Workspace Header + Hairline Summary Stats */}
          <section
            aria-label="Teaching overview"
            className="flex flex-col gap-6 pb-6 border-b border-border lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium tracking-wide text-accent-ink uppercase">
                Spring 2026 · Faculty Workspace
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                Welcome back, {firstName}
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground max-w-xl">
                Upload lecture documents once, monitor automated Tier 1 outputs, and verify Tier 2 Braille and simplified text.
              </p>
            </div>

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 shrink-0">
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Courses</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {teacherOfferings.length}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Students</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {totalStudents}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Materials</dt>
                <dd className="font-serif text-2xl font-normal text-foreground tabular-nums mt-0.5">
                  {allContent.length}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="font-mono text-xs text-muted-foreground">Needs review</dt>
                <dd className="font-serif text-2xl font-normal text-accent-ink tabular-nums mt-0.5">
                  {pendingReviews.length}
                </dd>
              </div>
            </dl>
          </section>

          {/* Onboarding Guide */}
          {showHint && (
            <section
              aria-label="Getting started as a teacher"
              className="rounded-2xl border border-border bg-secondary p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-3 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs font-medium text-accent-ink whitespace-nowrap">Quick Start</span>
                    <span className="h-1 w-1 rounded-full bg-primary shrink-0" aria-hidden="true" />
                    <h2 className="font-serif text-lg font-normal text-foreground">
                      Getting started as a teacher
                    </h2>
                  </div>
                  <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm text-foreground">
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">01 · Upload</span>
                      Upload a PDF, DOCX, or TXT file from any course offering.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">02 · Tier 1</span>
                      Transcripts, neural audio, and high-contrast PDFs generate automatically.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">03 · Tier 2</span>
                      Review Gemini simplified text and Braille outputs before release.
                    </li>
                    <li className="border-t border-border/80 pt-2.5">
                      <span className="font-mono text-xs text-accent-ink block mb-1">04 · Queue</span>
                      Monitor live conversion jobs from the Conversions queue.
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
            {/* Primary Column (8 cols): Courses & Recent Activity */}
            <div className="lg:col-span-8 space-y-10">
              <section aria-labelledby="my-courses-heading">
                <div className="flex items-end justify-between gap-4 mb-5">
                  <div>
                    <p className="font-mono text-xs text-accent-ink mb-1">Active Offerings</p>
                    <h2
                      id="my-courses-heading"
                      className="font-serif text-2xl font-normal tracking-tight text-foreground"
                    >
                      My Courses
                    </h2>
                  </div>
                  <Link href="/teacher/courses">
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full border-border bg-card px-4 min-h-11 text-xs font-medium text-foreground hover:bg-secondary gap-1.5"
                    >
                      All Courses <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>

                {!teacherOfferings || teacherOfferings.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card py-12 px-6 gap-3 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-accent-ink">
                      <GraduationCap className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-serif text-base text-foreground">No courses yet</p>
                      <p className="text-sm text-muted-foreground max-w-xs">
                        You have not been assigned to any courses yet. Contact your admin to get started.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {teacherOfferings.map((co: any) => (
                      <Link key={co.id} href={`/teacher/courses/${co.id}`}>
                        <article
                          className="group h-full flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary"
                          data-testid={`card-course-${co.id}`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="inline-flex items-center rounded-md bg-secondary px-2.5 py-0.5 font-mono text-xs font-medium text-accent-ink">
                                {co.course?.code}
                              </span>
                              <span className="font-mono text-xs font-medium text-muted-foreground">
                                Div {(co.divisions || []).join(", ")}
                              </span>
                            </div>

                            <h3 className="mt-3 text-base font-medium leading-snug text-foreground group-hover:text-primary transition-colors">
                              {co.course?.name}
                            </h3>
                          </div>

                          <div className="mt-5 pt-3 border-t border-border/60 flex items-center justify-between gap-3 font-mono text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1.5">
                              <Users className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
                              {co.studentCount ?? 0} students
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <FileText className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
                              {co.contentCount ?? 0} items
                            </span>
                          </div>
                        </article>
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              <section aria-labelledby="recent-content-heading">
                <div className="mb-5">
                  <p className="font-mono text-xs text-accent-ink mb-1">Pipeline Status</p>
                  <h2
                    id="recent-content-heading"
                    className="font-serif text-2xl font-normal tracking-tight text-foreground"
                  >
                    Recent Content Activity
                  </h2>
                </div>

                {!recentContent || recentContent.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card py-10 px-6 gap-3 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-accent-ink">
                      <FolderOpen className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-serif text-base text-foreground">No content uploaded yet</p>
                      <p className="text-sm text-muted-foreground">
                        Upload your first document from a course page or the Content Library.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-border bg-card divide-y divide-border/60 overflow-hidden">
                    {recentContent.map((ci: any) => {
                      const co = teacherOfferings.find((c: any) => c.id === ci.courseOfferingId);
                      const convProgress = ci.conversionProgress || {};
                      return (
                        <Link
                          key={ci.id}
                          href={`/student/content/${ci.id}`}
                          className="block"
                        >
                          <div
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-secondary/40 transition-colors cursor-pointer"
                            data-testid={`row-content-${ci.id}`}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">{ci.title}</p>
                              <p className="font-mono text-xs text-muted-foreground mt-0.5">
                                {co?.course?.code ?? ci.courseName ?? "Course"} · Uploaded {formatTimeAgo(ci.uploadedAt || ci.createdAt)}
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 flex-wrap">
                              <div className="flex items-center gap-1.5 font-mono text-xs">
                                {convProgress.tier1 === "completed" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-accent-ink">
                                    <CheckCircle className="h-3 w-3" aria-hidden="true" /> T1
                                  </span>
                                ) : convProgress.tier1 === "in_progress" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> T1
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-red-900 dark:bg-red-950/60 dark:text-red-200">
                                    <AlertCircle className="h-3 w-3" aria-hidden="true" /> T1
                                  </span>
                                )}

                                {convProgress.tier2 === "completed" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-accent-ink">
                                    <CheckCircle className="h-3 w-3" aria-hidden="true" /> T2
                                  </span>
                                ) : convProgress.tier2 === "ready_for_review" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-foreground">
                                    <Clock className="h-3 w-3 text-primary" aria-hidden="true" /> T2 Review
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> T2
                                  </span>
                                )}
                              </div>
                              <StatusChip status={ci.publishStatus} />
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Secondary Rail (4 cols): Dark Slate Conversion Queue + Quick Links */}
            <aside className="lg:col-span-4 space-y-6">
              <section
                aria-labelledby="conversion-queue-heading"
                className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-5 sm:p-6 space-y-5"
              >
                <div>
                  <p className="font-mono text-xs text-surface-inverse-accent">Tier 2 Approval</p>
                  <h2 id="conversion-queue-heading" className="font-serif text-lg font-normal text-surface-inverse-foreground mt-0.5">
                    Conversion Queue
                  </h2>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-surface-inverse-card px-3.5 py-2.5 text-sm">
                    <span className="text-surface-inverse-foreground">40-cell Braille (.brf)</span>
                    <span className="font-mono text-xs font-medium text-surface-inverse-accent tabular-nums">
                      {brailleCount} pending
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-surface-inverse-card px-3.5 py-2.5 text-sm">
                    <span className="text-surface-inverse-foreground">Simplified Text</span>
                    <span className="font-mono text-xs font-medium text-surface-inverse-accent tabular-nums">
                      {simplifiedCount} pending
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-surface-inverse-card px-3.5 py-2.5 text-sm">
                    <span className="text-surface-inverse-muted">In Progress</span>
                    <span className="font-mono text-xs text-surface-inverse-foreground tabular-nums">
                      {inProgress.length} jobs
                    </span>
                  </div>
                </div>

                <Link href="/teacher/conversions" className="block pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary text-xs font-medium min-h-11 gap-1.5"
                    data-testid="link-review-queue"
                  >
                    Review Queue <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </Link>
              </section>

              <section
                aria-label="Quick navigation"
                className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-3"
              >
                <p className="font-mono text-xs text-accent-ink">Shortcuts</p>
                <div className="divide-y divide-border/60">
                  <Link href="/teacher/content">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Content Library</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                  <Link href="/announcements">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Course Announcements</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                  <Link href="/messages">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Student Messages</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}
