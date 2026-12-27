import { Link } from "wouter";
import { fetchWithAuth } from "@/lib/queryClient";
import { useState, useCallback, useRef, type KeyboardEvent } from "react";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  Accessibility,
  BookOpen,
  BarChart3,
  AlertTriangle,
  XCircle,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  Loader2,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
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
  LineChart,
  Line,
  Legend,
} from "recharts";

const CHART_COLORS = ["#0d7480", "#1f3038", "#3d8f99", "#5d6b72", "#7ccbd4"];

const TOOLTIP_STYLE = {
  backgroundColor: "#ffffff",
  border: "1px solid #d7dfe3",
  borderRadius: "12px",
  fontSize: "12px",
  color: "#1f3038",
};

interface HierarchyNode {
  id: string;
  name: string;
  type: string;
  children: HierarchyNode[];
  studentCount: number;
}

/* ───────────────────── Accessible Tree Node ───────────────────── */

interface TreeNodeProps {
  node: HierarchyNode;
  level: number;
  selectedId: string | null;
  onSelect: (node: HierarchyNode) => void;
}

function TreeNode({ node, level, selectedId, onSelect }: TreeNodeProps) {
  const [isExpanded, setIsExpanded] = useState(level < 2);
  const hasChildren = node.children.length > 0;
  const isActive = selectedId === node.id;
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggle = useCallback(() => {
    onSelect(node);
    if (hasChildren) setIsExpanded((prev) => !prev);
  }, [node, hasChildren, onSelect]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>) => {
      switch (e.key) {
        case "ArrowRight":
          if (hasChildren && !isExpanded) {
            setIsExpanded(true);
            e.preventDefault();
          } else if (hasChildren && isExpanded) {
            const next = btnRef.current?.parentElement?.querySelector<HTMLButtonElement>('[role="treeitem"] > button');
            next?.focus();
            e.preventDefault();
          }
          break;
        case "ArrowLeft":
          if (hasChildren && isExpanded) {
            setIsExpanded(false);
            e.preventDefault();
          } else {
            const parentItem = btnRef.current
              ?.closest('[role="treeitem"]')
              ?.parentElement?.closest('[role="treeitem"]');
            const parentBtn = parentItem?.querySelector<HTMLButtonElement>(":scope > button");
            parentBtn?.focus();
            e.preventDefault();
          }
          break;
        case "ArrowDown": {
          e.preventDefault();
          const all = Array.from(
            btnRef.current?.closest('[role="tree"]')?.querySelectorAll<HTMLButtonElement>('[role="treeitem"] > button') ??
              []
          );
          const idx = all.indexOf(btnRef.current!);
          if (idx >= 0 && idx < all.length - 1) all[idx + 1].focus();
          break;
        }
        case "ArrowUp": {
          e.preventDefault();
          const all = Array.from(
            btnRef.current?.closest('[role="tree"]')?.querySelectorAll<HTMLButtonElement>('[role="treeitem"] > button') ??
              []
          );
          const idx = all.indexOf(btnRef.current!);
          if (idx > 0) all[idx - 1].focus();
          break;
        }
        case "Enter":
        case " ":
          e.preventDefault();
          toggle();
          break;
      }
    },
    [hasChildren, isExpanded, toggle]
  );

  const typeLabel = node.type.charAt(0).toUpperCase() + node.type.slice(1);

  return (
    <div
      role="treeitem"
      aria-expanded={hasChildren ? isExpanded : undefined}
      aria-selected={isActive}
      aria-label={`${typeLabel}: ${node.name}${hasChildren ? `, ${node.children.length} children` : ""}`}
    >
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        style={{ paddingLeft: `${level * 20 + 8}px` }}
        className={`flex min-h-11 items-center gap-1.5 w-full text-left py-2 pr-2.5 rounded-lg text-sm transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-[-2px] ${
          isActive
            ? "bg-surface-inverse text-surface-inverse-foreground"
            : "hover:bg-secondary text-foreground"
        }`}
        data-testid={`tree-node-${node.id}`}
        aria-label={`${typeLabel}: ${node.name}`}
      >
        {hasChildren ? (
          <ChevronRight
            className={`h-4 w-4 shrink-0 transition-transform duration-200 ease-out ${
              isExpanded ? "rotate-90" : ""
            } ${isActive ? "text-surface-inverse-accent" : "text-muted-foreground"}`}
            aria-hidden="true"
          />
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <span className="truncate flex-1 text-[13px] font-medium">{node.name}</span>
        <span
          className={`font-mono text-xs shrink-0 tabular-nums ${
            isActive ? "text-surface-inverse-accent" : "text-muted-foreground"
          }`}
        >
          {node.studentCount}
        </span>
      </button>

      {isExpanded && hasChildren && (
        <div role="group">
          {node.children.map((child) => (
            <TreeNode key={child.id} node={child} level={level + 1} selectedId={selectedId} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────────────── Breadcrumb Builder ───────────────────── */

function buildBreadcrumb(tree: HierarchyNode | null, targetId: string): string[] {
  if (!tree) return [];
  if (tree.id === targetId) return [tree.name];
  for (const child of tree.children) {
    const path = buildBreadcrumb(child, targetId);
    if (path.length > 0) return [tree.name, ...path];
  }
  return [];
}

/* ───────────────────── Admin Dashboard ───────────────────── */

export default function AdminDashboard() {
  const { user } = useAuth();
  const [selectedNode, setSelectedNode] = useState<HierarchyNode | null>(null);

  const { data: stats, isLoading: statsLoading, error: statsError, refetch: refetchStats } = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () => fetchWithAuth("/api/admin/dashboard/stats"),
    enabled: !!user,
  });

  const {
    data: hierarchyTree,
    isLoading: hierarchyLoading,
    error: hierarchyError,
    refetch: refetchHierarchy,
  } = useQuery({
    queryKey: ["admin-hierarchy", user?.instituteId],
    queryFn: () => fetchWithAuth(`/api/institutes/${user!.instituteId}/hierarchy`),
    enabled: !!user?.instituteId,
    staleTime: 5 * 60 * 1000,
  });

  const { data: alertsData } = useQuery({
    queryKey: ["admin-alerts"],
    queryFn: () => fetchWithAuth("/api/admin/dashboard/alerts"),
    enabled: !!user,
  });

  if (statsLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Admin Dashboard" breadcrumb="Loading..." />
        <main id="main-content" className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-medium">Loading institute telemetry…</p>
          </div>
        </main>
      </div>
    );
  }

  if (statsError) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Admin Dashboard" breadcrumb="" />
        <main id="main-content" className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-border bg-card p-6 text-center space-y-4">
            <div className="space-y-1.5">
              <p className="font-serif text-lg text-foreground">Could not load dashboard data</p>
              <p className="text-sm text-muted-foreground">{(statsError as Error).message}</p>
            </div>
            <Button
              type="button"
              onClick={() => refetchStats()}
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

  const s = stats || {};
  const alerts: any[] = alertsData?.alerts ?? [];

  const statCards = [
    {
      label: "Total Students",
      value: (s.totalStudents ?? 0).toLocaleString(),
      icon: Users,
      trend: s.studentTrend ?? "—",
      up: !(s.studentTrend ?? "").startsWith("-"),
    },
    {
      label: "With Disabilities",
      value: (s.studentsWithDisabilities ?? 0).toLocaleString(),
      icon: Accessibility,
      trend: s.disabledTrend ?? "—",
      up: !(s.disabledTrend ?? "").startsWith("-"),
    },
    {
      label: "Teachers",
      value: (s.totalTeachers ?? 0).toString(),
      icon: BookOpen,
      trend: s.teacherTrend ?? "—",
      up: !(s.teacherTrend ?? "").startsWith("-"),
    },
    {
      label: "Content Items",
      value: (s.contentItems ?? 0).toLocaleString(),
      icon: BarChart3,
      trend: s.contentTrend ?? "—",
      up: !(s.contentTrend ?? "").startsWith("-"),
    },
    {
      label: "Coverage",
      value: `${s.accessibilityCoverage ?? 0}%`,
      icon: BarChart3,
      trend: s.accessibilityCoverage > 80 ? "Good" : "Needs work",
      up: (s.accessibilityCoverage ?? 0) > 80,
    },
    {
      label: "Failure Rate",
      value: `${s.conversionFailureRate ?? 0}%`,
      icon: AlertTriangle,
      trend: s.conversionFailureRate < 5 ? "Healthy" : "High",
      up: (s.conversionFailureRate ?? 0) < 5,
    },
  ];

  const disabilityBreakdown = s.disabilityBreakdown ?? [];
  const formatUsage = s.formatUsage ?? [];
  const monthlyConversions = s.monthlyConversions ?? [];

  const breadcrumb = selectedNode ? buildBreadcrumb(hierarchyTree, selectedNode.id) : [];

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Admin Dashboard" breadcrumb={hierarchyTree?.name ?? "Institute"} />

      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-[1360px] space-y-8">
          {/* Editorial Workspace Header */}
          <section
            aria-label="Institute administration overview"
            className="flex flex-col gap-5 pb-6 border-b border-border lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium tracking-wide text-accent-ink uppercase">
                Spring 2026 · {hierarchyTree?.name ?? "Institute"} · Administration
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                Institute Overview
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground max-w-xl">
                Monitor academic hierarchy, student accessibility coverage, format adoption, and conversion reliability.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link href="/admin/hierarchy">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full border-border bg-card px-4 min-h-11 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Hierarchy
                </Button>
              </Link>
              <Link href="/admin/users">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full border-border bg-card px-4 min-h-11 text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Users
                </Button>
              </Link>
              <Link href="/admin/analytics">
                <Button
                  size="sm"
                  className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground px-4 min-h-11 text-xs font-medium gap-1.5"
                >
                  Analytics <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </section>

          {/* 6 KPI Stat Strip */}
          <section aria-label="Key metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {statCards.map((stat) => {
              const Icon = stat.icon;
              return (
                <article
                  key={stat.label}
                  className="rounded-2xl border border-border bg-card p-4 flex flex-col justify-between gap-3"
                  data-testid={`stat-card-${stat.label.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  <div className="flex items-start justify-between gap-2 min-h-[2rem] xl:min-h-0">
                    <span className="font-mono text-xs leading-snug text-muted-foreground">{stat.label}</span>
                    <Icon className="h-3.5 w-3.5 text-accent-ink shrink-0 mt-0.5" aria-hidden="true" />
                  </div>
                  <p className="font-serif text-2xl sm:text-[28px] font-normal leading-none tracking-tight text-foreground tabular-nums">
                    {stat.value}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs ${
                        stat.up
                          ? "bg-secondary text-accent-ink"
                          : "bg-red-50 text-red-900 dark:bg-red-950/60 dark:text-red-200"
                      }`}
                    >
                      {stat.up ? (
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-3 w-3" aria-hidden="true" />
                      )}
                      {stat.trend}
                    </span>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Main 12-Col Grid: Hierarchy (3) | Charts (6) | Alerts & Shortcuts (3) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hierarchy Tree Panel */}
            <section
              aria-labelledby="hierarchy-heading"
              className="lg:col-span-3 rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <div>
                <p className="font-mono text-xs text-accent-ink">Structure</p>
                <h2 id="hierarchy-heading" className="font-serif text-lg font-normal text-foreground mt-0.5">
                  Hierarchy
                </h2>
              </div>

              {selectedNode && (
                <div className="rounded-xl border border-border bg-secondary p-3 text-xs space-y-2">
                  <p className="font-mono text-xs text-foreground leading-snug">
                    {breadcrumb.join(" › ")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedNode(null)}
                    className="inline-flex min-h-11 items-center rounded-full px-3 font-mono text-xs font-medium text-accent-ink hover:bg-background transition-colors"
                    data-testid="button-clear-hierarchy-filter"
                  >
                    Clear filter
                  </button>
                </div>
              )}

              <div className="max-h-[420px] overflow-auto pr-1" role="tree" aria-label="Institute hierarchy">
                {hierarchyLoading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                    <span>Loading hierarchy…</span>
                  </div>
                ) : hierarchyError ? (
                  <div className="space-y-2 py-2 text-xs text-muted-foreground">
                    <p>Could not load hierarchy.</p>
                    <button
                      type="button"
                      onClick={() => refetchHierarchy()}
                      className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 font-mono text-xs text-foreground hover:bg-secondary transition-colors"
                    >
                      Retry
                    </button>
                  </div>
                ) : hierarchyTree ? (
                  <TreeNode
                    node={hierarchyTree}
                    level={0}
                    selectedId={selectedNode?.id ?? null}
                    onSelect={setSelectedNode}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">No hierarchy data</p>
                )}
              </div>
            </section>

            {/* Charts Panel */}
            <section
              aria-labelledby="metrics-heading"
              className="lg:col-span-6 rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-6"
            >
              <div>
                <p className="font-mono text-xs text-accent-ink">Telemetry</p>
                <h2 id="metrics-heading" className="font-serif text-xl font-normal text-foreground mt-0.5">
                  Accessibility Metrics
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-border/60">
                <div>
                  <p className="font-mono text-xs text-muted-foreground mb-3">Disability Distribution</p>
                  {disabilityBreakdown.length > 0 ? (
                    <>
                      <ResponsiveContainer width="100%" height={210}>
                        <PieChart margin={{ top: 12, right: 16, bottom: 12, left: 16 }}>
                          <Pie
                            data={disabilityBreakdown}
                            dataKey="count"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            outerRadius={54}
                            innerRadius={26}
                            paddingAngle={2}
                            isAnimationActive={false}
                            label={({ percentage }: any) => `${percentage}%`}
                            labelLine={false}
                          >
                            {disabilityBreakdown.map((_: any, i: number) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={TOOLTIP_STYLE} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-3">
                        {disabilityBreakdown.map((d: any, i: number) => (
                          <div key={d.name} className="flex items-center gap-1.5 text-xs text-foreground">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                              aria-hidden="true"
                            />
                            <span>{String(d.name).replace(/_/g, " ")}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="h-[210px] flex items-center justify-center rounded-xl bg-secondary/40 text-xs text-muted-foreground text-center px-4">
                      No self-reported accommodation profiles recorded yet.
                    </div>
                  )}
                </div>

                <div>
                  <p className="font-mono text-xs text-muted-foreground mb-3">Format Output (Items)</p>
                  {formatUsage.some((f: any) => (f.usage ?? 0) > 0) ? (
                    <ResponsiveContainer width="100%" height={210}>
                      <BarChart data={formatUsage} layout="vertical" margin={{ left: 0, right: 16 }}>
                        <CartesianGrid stroke="#ecf0f2" strokeDasharray="3 3" horizontal={false} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 12, fill: "#48565d" }}
                          axisLine={{ stroke: "#d7dfe3" }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="format"
                          tick={{ fontSize: 12, fill: "#48565d" }}
                          width={82}
                          axisLine={{ stroke: "#d7dfe3" }}
                          tickLine={false}
                        />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Bar dataKey="usage" fill="#0d7480" radius={[0, 6, 6, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-[210px] flex items-center justify-center rounded-xl bg-secondary/40 text-xs text-muted-foreground text-center px-4">
                      No converted formats ready yet. Upload and approve a lesson to populate metrics.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <p className="font-mono text-xs text-muted-foreground mb-3">Monthly Conversions</p>
                <ResponsiveContainer width="100%" height={190}>
                  <LineChart data={monthlyConversions}>
                    <CartesianGrid stroke="#ecf0f2" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 12, fill: "#48565d" }}
                      axisLine={{ stroke: "#d7dfe3" }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: "#48565d" }}
                      axisLine={{ stroke: "#d7dfe3" }}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="conversions"
                      name="Conversions"
                      stroke="#0d7480"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#0d7480" }}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="students"
                      name="Students"
                      stroke="#5d6b72"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#5d6b72" }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Right Rail: Dark Slate System Alerts + Admin Shortcuts */}
            <aside className="lg:col-span-3 space-y-6">
              <section
                aria-labelledby="alerts-heading"
                className="rounded-2xl bg-surface-inverse text-surface-inverse-foreground p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-surface-inverse-accent">Pipeline Health</p>
                    <h2 id="alerts-heading" className="font-serif text-lg font-normal text-surface-inverse-foreground mt-0.5">
                      Alerts
                    </h2>
                  </div>
                  <span className="font-mono text-xs rounded-full bg-surface-inverse-card border border-white/10 px-2.5 py-0.5 text-surface-inverse-accent tabular-nums">
                    {alerts.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {alerts.length > 0 ? (
                    alerts.map((alert: any, i: number) => (
                      <div
                        key={alert.jobId || i}
                        className="rounded-xl border border-white/10 bg-surface-inverse-card p-3 text-xs space-y-1"
                      >
                        <p className="font-medium flex items-start gap-1.5 text-surface-inverse-foreground">
                          <XCircle className="h-3.5 w-3.5 text-[#fca5a5] shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{alert.message}</span>
                        </p>
                        {alert.errorMessage && (
                          <p className="font-mono text-xs text-surface-inverse-muted pl-5">{alert.errorMessage}</p>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-surface-inverse-card p-3 text-xs text-surface-inverse-foreground">
                      <CheckCircle2 className="h-4 w-4 text-surface-inverse-accent shrink-0" aria-hidden="true" />
                      <span>No active pipeline alerts</span>
                    </div>
                  )}
                </div>

                <Link href="/admin/conversions" className="block pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full rounded-full bg-surface-inverse-foreground text-surface-inverse hover:bg-secondary text-xs font-medium min-h-11"
                    data-testid="link-view-all-alerts"
                  >
                    View All Alerts
                  </Button>
                </Link>
              </section>

              <section
                aria-label="Admin workspace links"
                className="rounded-2xl border border-border bg-card p-5 space-y-3"
              >
                <p className="font-mono text-xs text-accent-ink">Management</p>
                <div className="divide-y divide-border/60">
                  <Link href="/admin/courses">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Course Catalog</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                  <Link href="/admin/enrollment">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Cohort Enrollment</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
                  <Link href="/admin/settings">
                    <div className="flex min-h-11 items-center justify-between py-2.5 text-sm text-foreground hover:text-primary transition-colors">
                      <span>Institute Settings</span>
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
