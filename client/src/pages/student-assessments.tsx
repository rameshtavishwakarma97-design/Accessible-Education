import { fetchWithAuth } from "@/lib/queryClient";
import { Link } from "wouter";
import { TopBar } from "@/components/top-bar";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusChip } from "@/components/disability-chips";
import { useAuth } from "@/lib/auth-context";
import { useAccessibility } from "@/lib/accessibility-context";
import { useQuery } from "@tanstack/react-query";
import { Clock, ArrowRight, Loader2 } from "lucide-react";

function getDaysUntil(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const now = new Date();
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return null;
  return Math.ceil((target.getTime() - now.getTime()) / 86400000);
}

function formatDueLabel(days: number | null): string {
  if (days === null) return "Flexible";
  if (days < 0) return `Overdue (${Math.abs(days)}d)`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `${days}d left`;
}

export default function StudentAssessments() {
  const { user } = useAuth();
  const { preferences } = useAccessibility();
  const timeMultiplier = preferences.extendedTimeMultiplier || 1.0;

  const { data: myCourses } = useQuery({
    queryKey: ["student-courses"],
    queryFn: () => fetchWithAuth("/api/me/courses"),
    enabled: !!user,
  });

  const courseIds = (myCourses || []).map((c: any) => c.id);
  const { data: assessmentsData, isLoading } = useQuery({
    queryKey: ["student-assessments", courseIds],
    queryFn: async () => {
      const all = await Promise.all(
        courseIds.map((coId: string) =>
          fetchWithAuth(`/api/assessments?courseOfferingId=${coId}`).catch(() => [])
        )
      );
      return all.flat();
    },
    enabled: !!user && courseIds.length > 0,
  });

  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Assessments" breadcrumb="Current Term" />
        <main className="flex-1 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
        </main>
      </div>
    );
  }

  const assessments: any[] = assessmentsData ?? [];
  const courses: any[] = myCourses ?? [];
  const upcoming = assessments.filter((a: any) => a.status === "upcoming" || a.status === "in_progress");
  const past = assessments.filter((a: any) => a.status === "completed" || a.status === "graded");

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Assessments" breadcrumb="Current Term · 2026–2027" />
      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[960px] space-y-8">
          <header className="pb-5 border-b border-border space-y-1">
            <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
              Assessments
            </h1>
            <p className="text-sm text-muted-foreground">
              Quizzes, assignments, and exams with your active extended-time setting ({timeMultiplier.toFixed(1)}x) applied automatically.
            </p>
          </header>

          <section className="space-y-4">
            <h2 className="font-serif text-xl font-normal text-foreground">Upcoming & In Progress</h2>
            <div className="space-y-3">
              {upcoming.map((a: any) => {
                const co = courses.find((c: any) => c.id === a.courseOfferingId);
                const days = getDaysUntil(a.dueDate);
                const baseMinutes = a.durationMinutes || a.timeLimitMinutes || 30;
                const adjustedMinutes = Math.round(baseMinutes * timeMultiplier);
                const isUrgent = days !== null && days <= 2;

                return (
                  <Link key={a.id} href={`/student/assessments/${a.id}`}>
                    <Card
                      className="rounded-2xl border-border hover:border-primary transition-colors cursor-pointer"
                      data-testid={`card-assessment-${a.id}`}
                    >
                      <CardContent className="p-5 flex items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="font-mono text-xs bg-secondary text-accent-ink border-border">
                              {co?.course?.code || "COURSE"}
                            </Badge>
                            <h3 className="text-sm font-medium text-foreground">{a.title}</h3>
                          </div>
                          <p className="text-xs text-muted-foreground capitalize">
                            {a.type} · {a.questionCount || a.questions?.length || 0} questions ·{" "}
                            {timeMultiplier > 1
                              ? `${baseMinutes} min (${timeMultiplier.toFixed(1)}x = ${adjustedMinutes} min)`
                              : `${baseMinutes} min`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <StatusChip status={a.status} />
                          <Badge
                            variant="outline"
                            className={`text-xs font-mono ${
                              isUrgent
                                ? "text-destructive border-destructive/40 bg-red-50 dark:bg-red-950/30"
                                : "border-border text-muted-foreground"
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                            {formatDueLabel(days)}
                          </Badge>
                          <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                );
              })}
              {upcoming.length === 0 && (
                <p className="text-sm text-muted-foreground py-4">No upcoming assessments scheduled.</p>
              )}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="font-serif text-xl font-normal text-foreground">Completed</h2>
            <div className="space-y-3">
              {past.map((a: any) => {
                const co = courses.find((c: any) => c.id === a.courseOfferingId);
                return (
                  <Card key={a.id} className="rounded-2xl border-border" data-testid={`card-assessment-${a.id}`}>
                    <CardContent className="p-5 flex items-center justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="outline" className="font-mono text-xs bg-secondary text-accent-ink border-border">
                            {co?.course?.code || "COURSE"}
                          </Badge>
                          <h3 className="text-sm font-medium text-foreground">{a.title}</h3>
                        </div>
                        <p className="text-xs text-muted-foreground capitalize">
                          {a.type} · {a.questionCount || a.questions?.length || 0} questions
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <StatusChip status={a.status} />
                        {a.score !== undefined && a.score !== null && (
                          <Badge variant="outline" className="font-mono text-xs font-medium text-accent-ink border-border bg-secondary">
                            {a.score}/{a.maxScore || 50}
                          </Badge>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              {past.length === 0 && (
                <p className="text-sm text-muted-foreground py-4">No completed assessments yet.</p>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
