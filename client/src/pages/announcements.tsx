import { useState } from "react";
import { TopBar } from "@/components/top-bar";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { fetchWithAuth } from "@/lib/queryClient";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Megaphone, Loader2, Trash2 } from "lucide-react";

function formatTimeAgo(dateString?: string | null): string {
  if (!dateString) return "";
  const now = new Date();
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    content: "",
    urgent: false,
  });

  const {
    data: announcements,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["announcements"],
    queryFn: () => fetchWithAuth("/api/announcements"),
    enabled: !!user,
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch("/api/announcements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: data.title.trim(),
          content: data.content.trim(),
          urgent: data.urgent,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to create announcement");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["announcements"] });
      setFormData({ title: "", content: "", urgent: false });
      setShowForm(false);
      toast({ title: "Announcement published", description: "Visible to enrolled students now." });
    },
    onError: (err: Error) => {
      toast({ title: "Could not publish", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/announcements/${id}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to delete announcement");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["announcements"] });
      toast({ title: "Announcement deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not delete", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Announcements" breadcrumb="Campus Notices" />
        <main className="flex-1 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Announcements" breadcrumb="Campus Notices" />
        <main className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
          <p className="text-sm text-destructive">{(error as Error).message}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </main>
      </div>
    );
  }

  const items: any[] = Array.isArray(announcements) ? announcements : [];
  const canCreate = user?.role === "teacher" || user?.role === "admin";

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Announcements" breadcrumb="Campus Notices" />
      <main id="main-content" className="flex-1 overflow-auto px-5 py-6 sm:px-8">
        <div className="mx-auto max-w-[820px] space-y-5">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-serif text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
              Announcements
            </h1>
            {canCreate && !showForm && (
              <Button
                onClick={() => setShowForm(true)}
                data-testid="button-new-announcement"
                className="rounded-full"
              >
                + New Announcement
              </Button>
            )}
          </header>

          {canCreate && showForm && (
            <Card>
              <CardContent className="p-5 space-y-3">
                <h2 className="font-semibold text-sm">New Announcement</h2>
                <div className="space-y-1">
                  <Label htmlFor="ann-title">Title</Label>
                  <Input
                    id="ann-title"
                    value={formData.title}
                    onChange={(e) => setFormData((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Announcement title"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ann-content">Message</Label>
                  <Textarea
                    id="ann-content"
                    value={formData.content}
                    onChange={(e) => setFormData((p) => ({ ...p, content: e.target.value }))}
                    placeholder="Write your announcement..."
                    rows={3}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="ann-urgent"
                    checked={formData.urgent}
                    onCheckedChange={(v) => setFormData((p) => ({ ...p, urgent: v }))}
                  />
                  <Label htmlFor="ann-urgent">Mark as urgent</Label>
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    onClick={() => createMutation.mutate(formData)}
                    disabled={
                      !formData.title.trim() ||
                      !formData.content.trim() ||
                      createMutation.isPending
                    }
                    size="sm"
                    data-testid="button-submit-announcement"
                  >
                    {createMutation.isPending ? "Sending..." : "Publish"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowForm(false);
                      createMutation.reset();
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                {createMutation.isError && (
                  <p className="text-xs text-destructive">
                    {(createMutation.error as Error).message || "Failed to send. Please try again."}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {items.length === 0 && (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No announcements yet
              </CardContent>
            </Card>
          )}

          {items.map((a: any) => {
            const isUrgent = Boolean(a.urgent || a.isUrgent);
            const canDelete =
              user?.role === "admin" ||
              (user?.role === "teacher" && a.authorId === user.id);

            return (
              <Card
                key={a.id}
                className={isUrgent ? "border-l-2 border-l-[#C07B1A]" : ""}
                data-testid={`card-announcement-${a.id}`}
              >
                <CardContent className="p-5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isUrgent ? (
                        <AlertTriangle
                          className="h-4 w-4 text-[#C07B1A] shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Megaphone
                          className="h-4 w-4 text-muted-foreground shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <h2 className="font-semibold text-sm text-foreground">{a.title}</h2>
                      {isUrgent && (
                        <Badge
                          variant="outline"
                          className="no-default-active-elevate text-[10px] text-[#C07B1A] border-[#C07B1A]/30"
                        >
                          Urgent
                        </Badge>
                      )}
                    </div>
                    {canDelete && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                        onClick={() => deleteMutation.mutate(a.id)}
                        disabled={deleteMutation.isPending}
                        aria-label={`Delete announcement ${a.title}`}
                        data-testid={`button-delete-announcement-${a.id}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    {a.content}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground pt-1">
                    <span>
                      {a.senderName || "Faculty"} · {a.senderRole || "staff"}
                    </span>
                    <div className="flex items-center gap-2">
                      {a.courseName && (
                        <Badge
                          variant="outline"
                          className="no-default-active-elevate text-[10px]"
                        >
                          {a.courseName}
                        </Badge>
                      )}
                      <span>{formatTimeAgo(a.publishedAt || a.createdAt)}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </main>
    </div>
  );
}
