import { Link } from "wouter";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { fetchWithAuth } from "@/lib/queryClient";
import { TopBar } from "@/components/top-bar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  BookOpen,
  Users,
  FileText,
  CheckCircle2,
  Search,
  ArrowRight,
  Loader2,
  GraduationCap,
} from "lucide-react";

export default function TeacherCourses() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");

  const { data: dashData, isLoading, error, refetch } = useQuery({
    queryKey: ["teacher-dashboard"],
    queryFn: () => fetchWithAuth("/api/teacher/dashboard"),
    enabled: !!user,
  });

  const offerings: any[] = dashData?.courses ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return offerings;
    return offerings.filter((co: any) => {
      const code = String(co.course?.code || "").toLowerCase();
      const name = String(co.course?.name || "").toLowerCase();
      const desc = String(co.course?.description || "").toLowerCase();
      const divs = (co.divisions || []).join(" ").toLowerCase();
      return code.includes(q) || name.includes(q) || desc.includes(q) || divs.includes(q);
    });
  }, [offerings, search]);

  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="My Courses" breadcrumb="Faculty Workspace" />
        <main id="main-content" className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-medium">Loading your courses…</p>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="My Courses" breadcrumb="Faculty Workspace" />
        <main id="main-content" className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-border bg-card p-6 text-center space-y-4">
            <p className="font-serif text-lg text-foreground">Could not load courses</p>
            <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
            <Button
              type="button"
              onClick={() => refetch()}
              className="rounded-full bg-primary text-primary-foreground px-5 min-h-11 text-xs"
            >
              Try Again
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const totalStudents = offerings.reduce((sum: number, c: any) => sum + (c.studentCount ?? 0), 0);
  const totalMaterials = offerings.reduce((sum: number, c: any) => sum + (c.contentCount ?? 0), 0);

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="My Courses" breadcrumb="Spring 2026" />
      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1320px] space-y-6">
          <header className="flex flex-col gap-4 pb-5 border-b border-border sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <p className="font-mono text-xs text-accent-ink uppercase tracking-wide">
                Assigned Offerings
              </p>
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                My Courses
              </h1>
              <p className="text-sm text-muted-foreground">
                {offerings.length} course{offerings.length !== 1 ? "s" : ""} · {totalStudents} students · {totalMaterials} materials
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by code, title, division..."
                className="pl-9 rounded-full bg-card"
                aria-label="Search my courses"
                data-testid="input-search-teacher-courses"
              />
            </div>
          </header>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card py-14 px-6 gap-3 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-accent-ink">
                <GraduationCap className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="font-serif text-base text-foreground">
                {search ? "No matching courses" : "No courses assigned yet"}
              </p>
              <p className="text-sm text-muted-foreground max-w-xs">
                {search
                  ? `No assigned course matches "${search}".`
                  : "Contact your institute administrator to be assigned to a course offering."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((co: any) => (
                <article
                  key={co.id}
                  className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary"
                  data-testid={`teacher-course-card-${co.id}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <Badge variant="outline" className="font-mono text-xs bg-secondary text-accent-ink border-0">
                        {co.course?.code || "COURSE"}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {co.term || "Spring"} {co.year || 2026} · Div {(co.divisions || []).join(", ")}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="font-serif text-xl font-normal text-foreground group-hover:text-primary transition-colors">
                        {co.course?.name || "Untitled Course"}
                      </h2>
                      {co.course?.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {co.course.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 pt-4 border-t border-border/60 space-y-4">
                    <div className="grid grid-cols-3 gap-2 font-mono text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
                        {co.studentCount ?? 0}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
                        {co.contentCount ?? 0} items
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-accent-ink" aria-hidden="true" />
                        {co.publishedCount ?? 0} live
                      </span>
                    </div>

                    <Link href={`/teacher/courses/${co.id}`} className="block">
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full rounded-full justify-between text-xs min-h-10"
                        data-testid={`button-open-course-${co.id}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          Manage Course
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
