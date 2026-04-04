import { useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { Bell, MessageSquare, Megaphone, RefreshCw, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface TopBarProps {
  title?: string;
  breadcrumb?: string;
  unreadCount?: number;
}

export function TopBar({ title, breadcrumb, unreadCount = 0 }: TopBarProps) {
  const { role, user, setShowProfileSetup } = useAuth();
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const roleLabel = role === "student" ? "Student" : role === "teacher" ? "Teacher" : "Admin";

  const quickLinks =
    role === "admin"
      ? [
          { href: "/admin/conversions", label: "Pipeline Alerts & Conversions", icon: RefreshCw },
          { href: "/admin/analytics", label: "Institute Analytics", icon: Megaphone },
        ]
      : role === "teacher"
        ? [
            { href: "/teacher/conversions", label: "Conversion Review Queue", icon: RefreshCw },
            { href: "/messages", label: "Student Messages", icon: MessageSquare },
            { href: "/announcements", label: "Course Announcements", icon: Megaphone },
          ]
        : [
            { href: "/messages", label: "Messages", icon: MessageSquare },
            { href: "/announcements", label: "Announcements", icon: Megaphone },
          ];

  return (
    <header
      className="flex h-14 items-center justify-between gap-4 px-5 border-b border-border bg-card"
      role="banner"
      data-testid="top-bar"
    >
      <div className="flex items-center gap-3 min-w-0">
        <SidebarTrigger
          className="h-11 w-11 rounded-lg text-foreground hover:bg-secondary"
          data-testid="button-sidebar-toggle"
        />
        <div className="flex flex-col min-w-0">
          {title && (
            <span className="font-serif text-base font-medium leading-tight tracking-tight text-foreground truncate">
              {title}
            </span>
          )}
          {breadcrumb && (
            <nav aria-label="Breadcrumb" className="hidden sm:block">
              <span className="font-mono text-xs text-muted-foreground truncate block">{breadcrumb}</span>
            </nav>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Badge
          variant="outline"
          className="no-default-active-elevate rounded-full border-border bg-secondary px-2.5 py-0.5 font-mono text-xs font-medium text-foreground capitalize"
        >
          {roleLabel}
        </Badge>
        {role === "student" && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowProfileSetup(true)}
            data-testid="button-profile-setup"
            className="rounded-full border-border min-h-11 px-4 text-xs font-medium text-foreground hover:bg-secondary"
          >
            Profile Setup
          </Button>
        )}

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setNotificationsOpen(true)}
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          data-testid="button-notifications"
          className="h-11 w-11 rounded-full text-foreground hover:bg-secondary"
        >
          <div className="relative">
            <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-[9px] font-medium text-primary-foreground"
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </div>
        </Button>

        <Sheet open={notificationsOpen} onOpenChange={setNotificationsOpen}>
          <SheetContent side="right" className="bg-card text-card-foreground border-border">
            <SheetHeader>
              <SheetTitle className="font-serif text-xl font-normal text-foreground">
                Workspace Activity
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                {unreadCount > 0
                  ? `${unreadCount} unread item${unreadCount === 1 ? "" : "s"} waiting for review.`
                  : "Quick access to updates, queues, and messages."}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-6 space-y-2">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setNotificationsOpen(false)}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 text-sm font-medium text-foreground hover:bg-secondary transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-accent-ink" aria-hidden="true" />
                      {item.label}
                    </span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                );
              })}
            </div>
          </SheetContent>
        </Sheet>

        <Link
          href="/profile"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-secondary transition-colors"
          aria-label={user?.name ? `${user.name} — open profile settings` : "Open profile settings"}
          data-testid="avatar-user"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-inverse text-xs font-medium text-surface-inverse-foreground"
          >
            {(user?.name ?? "U").split(" ").map((n) => n[0]).join("").slice(0, 2)}
          </span>
        </Link>
      </div>
    </header>
  );
}
