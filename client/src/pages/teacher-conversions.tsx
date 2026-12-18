import { useState, useRef, useEffect } from "react";
import { fetchWithAuth } from "@/lib/queryClient";
import { TopBar } from "@/components/top-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StatusChip } from "@/components/disability-chips";
import { useAuth } from "@/lib/auth-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  SUPPORTED_LANGUAGES,
  type FidelityFlag,
  type LanguageAdaptation,
  type SupportedLanguage,
} from "@shared/lessonContract";
import type { LessonGraphResponse } from "@/components/content/bilingual-reader";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { Link } from "wouter";

function formatTimeAgo(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
  const diffMin = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

function getProgressValue(status: string): number {
  switch (status) {
    case "pending":
      return 15;
    case "in_progress":
    case "processing":
      return 50;
    case "ready_for_review":
      return 85;
    case "completed":
    case "approved":
    case "failed":
    case "rejected":
      return 100;
    default:
      return 0;
  }
}

function parseAdaptationLang(outputPath?: string | null): SupportedLanguage | null {
  if (!outputPath || !outputPath.startsWith("adaptation:")) return null;
  const code = outputPath.replace("adaptation:", "") as SupportedLanguage;
  return code in SUPPORTED_LANGUAGES ? code : null;
}

export default function TeacherConversions() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<"all" | "braille" | "simplified" | "audio" | "captions">("all");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [editingFlagId, setEditingFlagId] = useState<string | null>(null);
  const [editedText, setEditedText] = useState("");
  const reviewStartedRef = useRef<number>(Date.now());

  const { data: jobsData, isLoading, error, refetch } = useQuery<any[]>({
    queryKey: ["teacher-conversions"],
    queryFn: () => fetchWithAuth("/api/conversions/my-queue"),
    enabled: !!user,
    refetchInterval: (query) => {
      const jobs = (query.state.data as any[]) ?? [];
      const hasActive =
        Array.isArray(jobs) &&
        jobs.some((j: any) => j.status === "pending" || j.status === "in_progress" || j.status === "processing");
      return hasActive ? 4000 : false;
    },
  });

  const allJobs: any[] = Array.isArray(jobsData) ? jobsData : [];
  const filtered = filter === "all" ? allJobs : allJobs.filter((j: any) => j.formatType === filter);
  const selected = allJobs.find((j: any) => j.id === selectedJobId) || null;
  const selectedLang = parseAdaptationLang(selected?.outputPath);

  // Reset review timer whenever teacher picks a new job
  useEffect(() => {
    if (selectedJobId) {
      reviewStartedRef.current = Date.now();
      setEditingFlagId(null);
      setEditedText("");
    }
  }, [selectedJobId]);

  const { data: lessonData, isLoading: lessonLoading } = useQuery<LessonGraphResponse>({
    queryKey: ["lesson-graph", selected?.contentId],
    queryFn: () => fetchWithAuth(`/api/content/${selected!.contentId}/lesson-graph`),
    enabled: Boolean(selected?.contentId),
  });

  const activeAdaptation: LanguageAdaptation | null =
    selectedLang && lessonData?.languageAdaptations
      ? lessonData.languageAdaptations[selectedLang] || null
      : null;

  const getElapsedSec = () =>
    Math.max(1, Math.round((Date.now() - reviewStartedRef.current) / 1000));

  const reviewAdaptationMutation = useMutation({
    mutationFn: async (payload: {
      contentId: string;
      lang: SupportedLanguage;
      action: "resolve_flag" | "approve_all" | "reject_all";
      flagId?: string;
      flagStatus?: "approved_as_is" | "edited" | "rejected";
      editedText?: string;
    }) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(
        `/api/content/${payload.contentId}/adaptations/${payload.lang}/review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            action: payload.action,
            flagId: payload.flagId,
            flagStatus: payload.flagStatus,
            editedText: payload.editedText,
            reviewDurationSec: getElapsedSec(),
          }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Review action failed.");
      }
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["teacher-conversions"] });
      queryClient.invalidateQueries({ queryKey: ["lesson-graph", vars.contentId] });
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard"] });
      if (vars.action === "approve_all") {
        setSelectedJobId(null);
        toast({
          title: "Approved and published",
          description: "Braille BRF and audio script were generated on the approved text.",
        });
      } else if (vars.action === "reject_all") {
        setSelectedJobId(null);
        toast({ title: "Adaptation rejected", description: "Lesson remains hidden from students." });
      } else {
        setEditingFlagId(null);
        setEditedText("");
        toast({ title: "Flag updated", description: "Resolution recorded for audit log." });
      }
    },
    onError: (err: Error) => {
      toast({ title: "Action failed", description: err.message, variant: "destructive" });
    },
  });

  const legacyJobMutation = useMutation({
    mutationFn: async ({ jobId, action }: { jobId: string; action: "approve" | "reject" | "retry" }) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/conversions/${jobId}/${action}`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Could not ${action} job`);
      }
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["teacher-conversions"] });
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard"] });
      if (vars.action !== "retry") setSelectedJobId(null);
      toast({
        title:
          vars.action === "approve"
            ? "Conversion approved"
            : vars.action === "reject"
              ? "Conversion rejected"
              : "Retry queued",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Action failed", description: err.message, variant: "destructive" });
    },
  });

  const isMutating = reviewAdaptationMutation.isPending || legacyJobMutation.isPending;

  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Conversion Queue" breadcrumb="Faculty Review" />
        <main className="flex-1 flex items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-sm">Loading review queue...</span>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Conversion Queue" breadcrumb="Faculty Review" />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <p className="text-sm font-medium text-destructive">Could not load conversion queue</p>
            <p className="text-xs text-muted-foreground">{(error as Error).message}</p>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => refetch()}>
              Retry Queue
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const flags: FidelityFlag[] = activeAdaptation?.fidelityAudit?.flags || [];
  const pendingFlagCount = flags.filter((f) => f.status === "pending").length;

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Conversion Queue" breadcrumb="Faculty Fidelity Review" />
      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1320px] space-y-6">
          <header className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-border">
            <div className="space-y-1">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                Fidelity Review Queue
              </h1>
              <p className="text-sm text-muted-foreground max-w-[65ch]">
                Inspect flagged lines side by side against the source file. Approving unlocks
                student access and builds Braille BRF and audio scripts from verified text.
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter queue">
              {(["all", "simplified", "braille", "audio", "captions"] as const).map((f) => (
                <Button
                  key={f}
                  variant={filter === f ? "default" : "outline"}
                  size="sm"
                  className="rounded-full text-xs min-h-9 px-3.5"
                  onClick={() => setFilter(f)}
                  data-testid={`button-filter-${f}`}
                >
                  {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
                </Button>
              ))}
            </div>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Queue Table */}
            <div className="lg:col-span-5 rounded-2xl border border-border bg-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full" aria-label="Conversion jobs">
                  <thead>
                    <tr className="border-b border-border bg-secondary/60">
                      <th scope="col" className="text-left text-xs font-medium p-3.5 text-foreground">
                        Lesson
                      </th>
                      <th scope="col" className="text-left text-xs font-medium p-3.5 text-foreground">
                        Status
                      </th>
                      <th scope="col" className="text-right text-xs font-medium p-3.5 text-foreground">
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filtered.map((j: any) => {
                      const lang = parseAdaptationLang(j.outputPath);
                      const isSelected = selectedJobId === j.id;
                      return (
                        <tr
                          key={j.id}
                          onClick={() => setSelectedJobId(j.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? "bg-accent" : "hover:bg-secondary/40"
                          }`}
                          data-testid={`row-job-${j.id}`}
                        >
                          <td className="p-3.5 space-y-1">
                            <p className="text-sm font-medium text-foreground">{j.contentTitle}</p>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span>{j.courseName || "Course"}</span>
                              {lang && (
                                <Badge variant="outline" className="font-mono text-xs">
                                  {SUPPORTED_LANGUAGES[lang].name}
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <div className="space-y-1.5 min-w-[110px]">
                              <StatusChip status={j.status} />
                              <div className="h-1 w-full rounded-full bg-secondary overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    j.status === "failed" ? "bg-destructive" : "bg-primary"
                                  }`}
                                  style={{ width: `${getProgressValue(j.status)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="p-3.5 text-right font-mono text-xs text-muted-foreground whitespace-nowrap">
                            {formatTimeAgo(j.updatedAt || j.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={3} className="p-10 text-center text-sm text-muted-foreground">
                          No conversion items waiting for review.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Side-by-Side Diff Inspector */}
            <div className="lg:col-span-7 space-y-5">
              {!selected ? (
                <section className="rounded-2xl border border-border bg-card p-10 text-center space-y-2">
                  <p className="font-serif text-lg font-normal text-foreground">
                    Select a lesson from the queue
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Flagged sentences appear side by side with the uploaded source for quick approval.
                  </p>
                </section>
              ) : (
                <>
                  {/* Dark Anchor Action Header */}
                  <section className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-surface-inverse-accent uppercase">
                            {selectedLang ? `${SUPPORTED_LANGUAGES[selectedLang].name} adaptation` : selected.formatType}
                          </span>
                          {activeAdaptation?.provider?.startsWith("stub") && (
                            <span className="font-mono text-xs text-surface-inverse-muted">
                              Sample pipeline
                            </span>
                          )}
                        </div>
                        <h2 className="font-serif text-2xl font-normal">
                          {selected.contentTitle}
                        </h2>
                      </div>
                      <Link href={`/student/content/${selected.contentId}`}>
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-full border-white/25 bg-transparent text-surface-inverse-foreground hover:bg-white/10 gap-1.5 text-xs"
                        >
                          Open Reader
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </Link>
                    </div>

                    {activeAdaptation && (
                      <dl className="grid grid-cols-3 gap-3 pt-1">
                        <div className="rounded-xl bg-surface-inverse-card p-3">
                          <dt className="font-mono text-xs text-surface-inverse-muted">Claims checked</dt>
                          <dd className="font-serif text-2xl tabular-nums">
                            {activeAdaptation.fidelityAudit.totalClaimsChecked}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-surface-inverse-card p-3">
                          <dt className="font-mono text-xs text-surface-inverse-muted">Pending flags</dt>
                          <dd className="font-serif text-2xl tabular-nums text-surface-inverse-accent">
                            {pendingFlagCount}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-surface-inverse-card p-3">
                          <dt className="font-mono text-xs text-surface-inverse-muted">Est. cost</dt>
                          <dd className="font-serif text-2xl tabular-nums">
                            ${activeAdaptation.estimatedCostUsd.toFixed(3)}
                          </dd>
                        </div>
                      </dl>
                    )}

                    {selected.status === "ready_for_review" && (
                      <div className="flex flex-wrap gap-2.5 pt-2">
                        <Button
                          type="button"
                          disabled={isMutating}
                          onClick={() =>
                            selectedLang && activeAdaptation
                              ? reviewAdaptationMutation.mutate({
                                  contentId: selected.contentId,
                                  lang: selectedLang,
                                  action: "approve_all",
                                })
                              : legacyJobMutation.mutate({ jobId: selected.id, action: "approve" })
                          }
                          className="rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary min-h-10 px-5 gap-1.5 text-xs font-medium"
                          data-testid="button-approve"
                        >
                          {isMutating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Approve and Publish
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          disabled={isMutating}
                          onClick={() =>
                            selectedLang && activeAdaptation
                              ? reviewAdaptationMutation.mutate({
                                  contentId: selected.contentId,
                                  lang: selectedLang,
                                  action: "reject_all",
                                })
                              : legacyJobMutation.mutate({ jobId: selected.id, action: "reject" })
                          }
                          className="rounded-full border-white/25 bg-transparent text-surface-inverse-foreground hover:bg-white/10 min-h-10 px-4 gap-1.5 text-xs"
                          data-testid="button-reject"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject Draft
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          disabled={isMutating}
                          onClick={() =>
                            legacyJobMutation.mutate({ jobId: selected.id, action: "retry" })
                          }
                          className="rounded-full text-surface-inverse-muted hover:text-surface-inverse-foreground hover:bg-white/10 min-h-10 px-4 gap-1.5 text-xs"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          Regenerate
                        </Button>
                      </div>
                    )}
                  </section>

                  {/* Fidelity Flags (Diff-Only Review) */}
                  {lessonLoading ? (
                    <div className="rounded-2xl border border-border bg-card p-6 flex items-center gap-3 text-muted-foreground">
                      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
                      <span className="text-sm">Loading side-by-side lesson diff...</span>
                    </div>
                  ) : activeAdaptation ? (
                    <div className="space-y-4">
                      {flags.length > 0 && (
                        <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 text-accent-ink" aria-hidden="true" />
                            <h3 className="font-serif text-xl font-normal text-foreground">
                              Flagged Passages ({flags.length})
                            </h3>
                          </div>

                          <div className="divide-y divide-border/60">
                            {flags.map((flag) => {
                              const isEditing = editingFlagId === flag.id;
                              return (
                                <div key={flag.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs">
                                      <span className="font-mono text-accent-ink">
                                        Page {flag.pageNumber}
                                      </span>
                                      <Badge variant="outline" className="text-xs capitalize">
                                        {flag.reason.replace("_", " ")}
                                      </Badge>
                                      <Badge variant="outline" className="text-xs capitalize">
                                        {flag.severity}
                                      </Badge>
                                    </div>
                                    <span className="font-mono text-xs text-muted-foreground capitalize">
                                      {flag.status.replace("_", " ")}
                                    </span>
                                  </div>

                                  <p className="text-xs text-muted-foreground">{flag.explanation}</p>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                                    <div className="rounded-xl bg-secondary/60 p-3.5 space-y-1">
                                      <p className="font-mono text-muted-foreground">Original source</p>
                                      <p className="text-foreground leading-relaxed">{flag.sourceExcerpt}</p>
                                    </div>
                                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-1">
                                      <p className="font-mono text-amber-900 dark:text-amber-200">
                                        Adapted output
                                      </p>
                                      <p className="text-foreground leading-relaxed">
                                        {flag.editedText || flag.adaptedExcerpt}
                                      </p>
                                    </div>
                                  </div>

                                  {isEditing ? (
                                    <div className="space-y-2">
                                      <Textarea
                                        rows={3}
                                        value={editedText}
                                        onChange={(e) => setEditedText(e.target.value)}
                                        className="rounded-xl text-xs"
                                      />
                                      <div className="flex items-center gap-2">
                                        <Button
                                          size="sm"
                                          className="rounded-full bg-primary text-primary-foreground text-xs"
                                          disabled={isMutating || !selectedLang}
                                          onClick={() =>
                                            selectedLang &&
                                            reviewAdaptationMutation.mutate({
                                              contentId: selected.contentId,
                                              lang: selectedLang,
                                              action: "resolve_flag",
                                              flagId: flag.id,
                                              flagStatus: "edited",
                                              editedText,
                                            })
                                          }
                                        >
                                          Save Fix
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="rounded-full text-xs"
                                          onClick={() => {
                                            setEditingFlagId(null);
                                            setEditedText("");
                                          }}
                                        >
                                          Cancel
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    flag.status === "pending" &&
                                    selectedLang && (
                                      <div className="flex flex-wrap gap-2">
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="rounded-full text-xs h-8"
                                          onClick={() =>
                                            reviewAdaptationMutation.mutate({
                                              contentId: selected.contentId,
                                              lang: selectedLang,
                                              action: "resolve_flag",
                                              flagId: flag.id,
                                              flagStatus: "approved_as_is",
                                            })
                                          }
                                        >
                                          Accept As-Is
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="rounded-full text-xs h-8"
                                          onClick={() => {
                                            setEditingFlagId(flag.id);
                                            setEditedText(flag.suggestedFix || flag.adaptedExcerpt);
                                          }}
                                        >
                                          Edit Text
                                        </Button>
                                      </div>
                                    )
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* Full Section Preview */}
                      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
                        <h3 className="font-serif text-xl font-normal text-foreground">
                          Adapted Sections Preview
                        </h3>
                        <div className="divide-y divide-border/60">
                          {activeAdaptation.sections.map((sec) => (
                            <div key={sec.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                              <p className="font-mono text-xs text-accent-ink">
                                Page {sec.pageNumber} · {sec.heading || "Section"}
                              </p>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap">
                                  {sec.originalText}
                                </p>
                                <p className="text-foreground leading-relaxed whitespace-pre-wrap">
                                  {sec.bilingualText.replace(/\*\*/g, "")}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    </div>
                  ) : (
                    <section className="rounded-2xl border border-border bg-card p-6 space-y-2">
                      <p className="text-sm font-medium text-foreground">
                        Legacy conversion item ({selected.formatType})
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Open the Reader to inspect the generated file, or approve/reject above.
                      </p>
                      {selected.status === "failed" && selected.errorMessage && (
                        <div className="rounded-xl bg-red-50 dark:bg-red-950/30 p-3 text-xs text-destructive">
                          {selected.errorMessage}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
