import { fetchWithAuth } from "@/lib/queryClient";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { useAccessibility } from "@/lib/accessibility-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Send, Loader2, Plus, Search, Mic, Square, Volume2, VolumeX } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

function formatTimeAgo(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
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

export default function MessagesPage() {
  const { user } = useAuth();
  const { preferences } = useAccessibility();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedThread, setSelectedThread] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "unread">("all");
  const [newMessage, setNewMessage] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [recipientId, setRecipientId] = useState("");
  const [subject, setSubject] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [isDictating, setIsDictating] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const { data: threadsData, isLoading } = useQuery({
    queryKey: ["threads"],
    queryFn: () => fetchWithAuth("/api/threads"),
    enabled: !!user,
  });

  const { data: contactsData } = useQuery<{ id: string; name: string; role: string; email: string }[]>({
    queryKey: ["message-contacts"],
    queryFn: () => fetchWithAuth("/api/messages/contacts"),
    enabled: !!user && composeOpen,
  });

  const threads: any[] = threadsData ?? [];
  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t: any) => {
      if (filterMode === "unread" && (t.unreadCount || 0) <= 0) return false;
      if (!q) return true;
      const participantNames = (t.participants || [])
        .map((p: any) => (typeof p === "string" ? p : p?.name || ""))
        .join(" ")
        .toLowerCase();
      return (
        String(t.courseName || t.title || "").toLowerCase().includes(q) ||
        String(t.lastMessage || "").toLowerCase().includes(q) ||
        participantNames.includes(q)
      );
    });
  }, [threads, searchQuery, filterMode]);

  const activeThread =
    (filteredThreads.some((t: any) => t.id === selectedThread)
      ? selectedThread
      : filteredThreads[0]?.id) ||
    selectedThread ||
    threads[0]?.id ||
    "";
  const thread = threads.find((t: any) => t.id === activeThread);

  const stopSpeech = useCallback(() => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    setSpeakingMessageId(null);
  }, []);

  const toggleReadAloud = useCallback(
    (msg: any) => {
      if (speakingMessageId === msg.id) {
        stopSpeech();
        return;
      }
      if (!("speechSynthesis" in window)) {
        toast({ title: "Read aloud unavailable", description: "Speech synthesis is not supported in this browser." });
        return;
      }
      stopSpeech();
      const utterance = new SpeechSynthesisUtterance(`${msg.senderName} says: ${msg.content}`);
      utterance.lang = preferences.primaryLanguage === "hi" ? "hi-IN" : "en-IN";
      utterance.rate = preferences.ttsSpeed || 1;
      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);
      setSpeakingMessageId(msg.id);
      window.speechSynthesis.speak(utterance);
    },
    [preferences.primaryLanguage, preferences.ttsSpeed, speakingMessageId, stopSpeech, toast]
  );

  const toggleDictation = useCallback(() => {
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsDictating(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast({ title: "Voice typing unavailable", description: "Use the text box to type your reply." });
      return;
    }
    stopSpeech();
    window.dispatchEvent(new CustomEvent("accessed-audio-pause"));
    const rec = new SR();
    rec.lang = preferences.primaryLanguage === "hi" ? "hi-IN" : "en-IN";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || "").trim();
      if (transcript) {
        setNewMessage((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setIsDictating(false);
    rec.onend = () => setIsDictating(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setIsDictating(true);
    } catch {
      setIsDictating(false);
    }
  }, [isDictating, preferences.primaryLanguage, stopSpeech, toast]);

  useEffect(() => {
    const onPause = () => stopSpeech();
    window.addEventListener("accessed-audio-pause", onPause);
    return () => {
      window.removeEventListener("accessed-audio-pause", onPause);
      stopSpeech();
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, [stopSpeech]);

  const { data: messagesData } = useQuery({
    queryKey: ["thread-messages", activeThread],
    queryFn: () => fetchWithAuth(`/api/threads/${activeThread}/messages`),
    enabled: !!user && !!activeThread,
  });

  useEffect(() => {
    if (!user || !activeThread || !thread || (thread.unreadCount ?? 0) <= 0) return;
    const token = localStorage.getItem("auth_token");
    fetch(`/api/threads/${activeThread}/read`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => {
        if (res.ok) {
          queryClient.invalidateQueries({ queryKey: ["threads"] });
          queryClient.invalidateQueries({ queryKey: ["messages-unread"] });
        }
      })
      .catch(() => {});
  }, [activeThread, thread?.unreadCount, user, queryClient]);

  const createThreadMutation = useMutation({
    mutationFn: async () => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch("/api/threads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          recipientId,
          courseName: subject.trim() || undefined,
          initialMessage: initialMessage.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Could not start conversation");
      return body;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["threads"] });
      queryClient.invalidateQueries({ queryKey: ["thread-messages", created.id] });
      setSelectedThread(created.id);
      setRecipientId("");
      setSubject("");
      setInitialMessage("");
      setComposeOpen(false);
      toast({
        title: created.reused ? "Opened existing conversation" : "Conversation started",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Could not start conversation", description: err.message, variant: "destructive" });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async (content: string) => {
      const token = localStorage.getItem("auth_token");
      const res = await fetch(`/api/threads/${activeThread}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ content, type: "text" }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Failed to send message");
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["thread-messages", activeThread] });
      queryClient.invalidateQueries({ queryKey: ["threads"] });
      queryClient.invalidateQueries({ queryKey: ["messages-unread"] });
      setNewMessage("");
    },
    onError: (err: Error) => {
      toast({ title: "Send failed", description: err.message, variant: "destructive" });
    },
  });

  const threadMessages: any[] = messagesData ?? [];

  if (isLoading) {
    return (
      <div className="flex flex-col h-full bg-background">
        <TopBar title="Messages" breadcrumb="Course Inbox" />
        <main className="flex-1 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-background">
      <TopBar title="Messages" breadcrumb="Course Inbox" />
      <main id="main-content" className="flex-1 overflow-auto md:overflow-hidden px-4 py-5 sm:px-8 sm:py-6">
        <div className="mx-auto max-w-[1320px] h-full flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-serif text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
              Messages
            </h1>
            <Button
              size="sm"
              className="rounded-full gap-1.5"
              onClick={() => setComposeOpen(true)}
              data-testid="button-new-message"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Message
            </Button>
            <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>New Conversation</DialogTitle>
                  <DialogDescription>
                    Start a direct message thread with faculty or students.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="msg-recipient">Recipient</Label>
                    <Select value={recipientId} onValueChange={setRecipientId}>
                      <SelectTrigger id="msg-recipient" data-testid="select-message-recipient">
                        <SelectValue placeholder="Choose a recipient" />
                      </SelectTrigger>
                      <SelectContent>
                        {(contactsData ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name} ({c.role})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="msg-subject">Topic or Course (optional)</Label>
                    <Input
                      id="msg-subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. MED101 — Chapter 2 doubt"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="msg-initial">Message</Label>
                    <Textarea
                      id="msg-initial"
                      value={initialMessage}
                      onChange={(e) => setInitialMessage(e.target.value)}
                      placeholder="Write your message..."
                      rows={3}
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setComposeOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    disabled={!recipientId || !initialMessage.trim() || createThreadMutation.isPending}
                    onClick={() => createThreadMutation.mutate()}
                    data-testid="button-create-thread"
                  >
                    {createThreadMutation.isPending ? "Sending..." : "Send"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          <div
            className="grid grid-cols-1 md:grid-cols-12 gap-5 flex-1 min-h-0"
            style={{ maxHeight: "calc(100vh - 180px)" }}
          >
            <aside className="md:col-span-4 space-y-2.5 overflow-auto pr-1">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-xs text-muted-foreground">
                    Conversations ({filteredThreads.length})
                  </h2>
                  <div className="flex items-center gap-1 rounded-full bg-secondary p-0.5" role="group" aria-label="Filter conversations">
                    <button
                      type="button"
                      onClick={() => setFilterMode("all")}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        filterMode === "all" ? "bg-card text-foreground border border-border" : "text-muted-foreground"
                      }`}
                      data-testid="button-filter-all-threads"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode("unread")}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        filterMode === "unread" ? "bg-card text-foreground border border-border" : "text-muted-foreground"
                      }`}
                      data-testid="button-filter-unread-threads"
                    >
                      Unread
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search faculty, course, or chat..."
                    className="h-9 pl-8 text-xs rounded-full bg-card"
                    aria-label="Search conversations"
                    data-testid="input-search-threads"
                  />
                </div>
              </div>
              <div
                role="listbox"
                aria-label="Conversation list"
                onKeyDown={(e) => {
                  if (filteredThreads.length === 0) return;
                  const idx = filteredThreads.findIndex((t: any) => t.id === activeThread);
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    const next = filteredThreads[(idx + 1) % filteredThreads.length];
                    if (next) setSelectedThread(next.id);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    const prev = filteredThreads[(idx - 1 + filteredThreads.length) % filteredThreads.length];
                    if (prev) setSelectedThread(prev.id);
                  }
                }}
                className="space-y-2"
              >
                {filteredThreads.map((t: any) => (
                  <button
                    key={t.id}
                    type="button"
                    role="option"
                    aria-selected={activeThread === t.id}
                    onClick={() => setSelectedThread(t.id)}
                    className={`w-full text-left rounded-xl border p-3.5 space-y-1 transition-colors ${
                      activeThread === t.id
                        ? "border-primary bg-accent"
                        : "border-border bg-card hover:bg-secondary/60"
                    }`}
                    data-testid={`thread-${t.id}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground truncate">
                        {t.courseName || t.title || "Thread"}
                      </span>
                      {(t.unreadCount || 0) > 0 && (
                        <Badge className="text-xs font-mono bg-primary text-primary-foreground">
                          {t.unreadCount}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{t.lastMessage}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {t.lastMessageTime ? formatTimeAgo(t.lastMessageTime) : ""}
                    </p>
                  </button>
                ))}
              </div>
              {filteredThreads.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {searchQuery || filterMode === "unread" ? "No matching conversations" : "No conversations"}
                </p>
              )}
            </aside>

            <section className="md:col-span-8 flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
              {thread ? (
                <>
                  <header className="border-b border-border px-5 py-3.5 bg-secondary/40">
                    <h2 className="font-serif text-lg font-normal text-foreground">
                      {thread.courseName || thread.title || "Thread"}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {(thread.participants || []).map((p: any) => p.name || p).join(" · ")}
                    </p>
                  </header>
                  <div
                    className="flex-1 overflow-auto p-5 space-y-3"
                    role="log"
                    aria-live="polite"
                    aria-label="Messages"
                  >
                    {threadMessages.map((m: any) => {
                      const isOwn = m.senderId === user?.id;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${isOwn ? "justify-end" : "justify-start"}`}
                          data-testid={`message-${m.id}`}
                        >
                          <div
                            className={`max-w-[78%] rounded-2xl px-4 py-3 space-y-1 ${
                              isOwn
                                ? "bg-surface-inverse text-surface-inverse-foreground"
                                : "bg-secondary text-foreground"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p
                                className={`text-xs font-medium ${
                                  isOwn ? "text-surface-inverse-accent" : "text-accent-ink"
                                }`}
                              >
                                {m.senderName}
                              </p>
                              {!isOwn && (
                                <button
                                  type="button"
                                  onClick={() => toggleReadAloud(m)}
                                  aria-label={speakingMessageId === m.id ? "Stop reading message" : `Read message from ${m.senderName} aloud`}
                                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                                  data-testid={`button-read-message-${m.id}`}
                                >
                                  {speakingMessageId === m.id ? (
                                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                                  ) : (
                                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                            </div>
                            <p className="text-sm leading-relaxed">{m.content}</p>
                            <p
                              className={`font-mono text-xs ${
                                isOwn ? "text-surface-inverse-muted" : "text-muted-foreground"
                              }`}
                            >
                              {formatTimeAgo(m.createdAt || m.timestamp)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    {threadMessages.length === 0 && (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        No messages yet
                      </p>
                    )}
                  </div>
                  <div className="border-t border-border p-3.5 bg-background/50">
                    <div className="flex gap-2 items-end">
                      <Textarea
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && newMessage.trim() && !sendMutation.isPending) {
                            e.preventDefault();
                            sendMutation.mutate(newMessage.trim());
                          }
                        }}
                        placeholder="Type a message..."
                        className="min-h-[44px] max-h-[120px] resize-none rounded-xl bg-card"
                        aria-label="Type a message"
                        data-testid="textarea-message"
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant={isDictating ? "destructive" : "outline"}
                        className="h-11 w-11 shrink-0 rounded-full"
                        onClick={toggleDictation}
                        aria-label={isDictating ? "Stop voice dictation" : "Dictate message"}
                        data-testid="button-dictate-message"
                      >
                        {isDictating ? (
                          <Square className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Mic className="h-4 w-4" aria-hidden="true" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        className="h-11 w-11 shrink-0 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                        disabled={!newMessage.trim() || sendMutation.isPending}
                        onClick={() => sendMutation.mutate(newMessage.trim())}
                        aria-label="Send message"
                        data-testid="button-send-message"
                      >
                        {sendMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Send className="h-4 w-4" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
                  Select a conversation
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
