import { Badge } from "@/components/ui/badge";
import { FRIENDLY_CHIP_LABELS, type DisabilityType } from "@/lib/types";
import {
  Eye,
  EyeOff,
  Ear,
  EarOff,
  MicOff,
  Brain,
  BookOpen,
  Hand,
  Sparkles,
  HelpCircle,
} from "lucide-react";

const DISABILITY_ICONS: Record<DisabilityType, typeof Eye> = {
  blind: EyeOff,
  low_vision: Eye,
  deaf: EarOff,
  hard_of_hearing: Ear,
  mute: MicOff,
  speech_impaired: MicOff,
  adhd: Brain,
  dyslexia: BookOpen,
  autism: Sparkles,
  cognitive: Brain,
  motor: Hand,
  other: HelpCircle,
};

export function DisabilityChips({
  disabilities,
  size = "default",
}: {
  disabilities: DisabilityType[];
  size?: "default" | "small";
}) {
  const unique = [...new Set(disabilities.map((d) => FRIENDLY_CHIP_LABELS[d]))];

  return (
    <div className="flex flex-wrap gap-1">
      {unique.map((label) => {
        const disability = disabilities.find(
          (d) => FRIENDLY_CHIP_LABELS[d] === label
        )!;
        const Icon = DISABILITY_ICONS[disability];
        return (
          <Badge
            key={label}
            variant="secondary"
            className={`no-default-active-elevate font-normal ${size === "small" ? "text-xs px-2 py-0.5" : "text-xs"
              }`}
            data-testid={`chip-disability-${disability}`}
          >
            <Icon className={size === "small" ? "h-3 w-3 mr-1" : "h-3 w-3 mr-1"} aria-hidden="true" />
            {label}
          </Badge>
        );
      })}
    </div>
  );
}

export function FormatChips({
  formats,
  size = "default",
  statuses = {},
}: {
  formats: string[];
  size?: "default" | "small";
  statuses?: Record<string, string>;
}) {
  const allFormats = [
    { key: "transcript",    label: "Transcript",   short: "Trans" },
    { key: "simplified",    label: "Simplified",   short: "Simp"  },
    { key: "audio",         label: "Audio",        short: "Audio" },
    { key: "high_contrast", label: "High Contrast",short: "HC"    },
    { key: "braille",       label: "Braille",      short: "Braille"},
  ];

  const getChipStyle = (key: string) => {
    const status = statuses[key];
    if (status === "COMPLETED" || status === "APPROVED")
      return "border-accent-ink/30 bg-secondary text-accent-ink";
    if (status === "READYFORREVIEW")
      return "border-amber-800/30 bg-amber-50 text-amber-900 dark:border-amber-400/35 dark:bg-amber-950/60 dark:text-amber-200";
    if (status === "FAILED")
      return "border-red-800/30 bg-red-50 text-red-900 dark:border-red-400/35 dark:bg-red-950/60 dark:text-red-200";
    if (status === "IN_PROGRESS" || status === "CONVERTING")
      return "border-sky-800/30 bg-sky-50 text-sky-900 dark:border-sky-400/35 dark:bg-sky-950/60 dark:text-sky-200";
    // PENDING or not in formats array
    return formats.includes(key)
      ? "border-border bg-card text-foreground"
      : "border-dashed border-border bg-secondary/40 text-muted-foreground line-through";
  };

  const getStatusDot = (key: string) => {
    const status = statuses[key];
    if (status === 'COMPLETED' || status === 'APPROVED')
      return <span className="mr-0.5">✓</span>;
    if (status === 'READYFORREVIEW')
      return <span className="mr-0.5">👁</span>;
    if (status === 'FAILED')
      return <span className="mr-0.5">✗</span>;
    if (status === 'IN_PROGRESS' || status === 'CONVERTING')
      return (
        <svg
          className="inline h-2.5 w-2.5 animate-spin mr-0.5"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle className="opacity-25" cx="12" cy="12" r="10"
                  stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor"
                d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      );
    return null;
  };

  const getTooltip = (label: string, key: string) => {
    const status = statuses[key];
    if (status === "COMPLETED" || status === "APPROVED" || formats.includes(key)) {
      return `${label}: Ready`;
    }
    if (status === "READYFORREVIEW") return `${label}: Ready for faculty review`;
    if (status === "FAILED") return `${label}: Unavailable`;
    if (status === "IN_PROGRESS" || status === "CONVERTING") return `${label}: Converting`;
    return `${label}: Not generated`;
  };

  return (
    <div className="flex flex-wrap gap-1">
      {allFormats.map((f) => (
        <Badge
          key={f.key}
          variant="outline"
          title={getTooltip(f.label, f.key)}
          className={`no-default-active-elevate font-normal transition-colors
            ${size === "small"
              ? "text-[0.6875rem] leading-tight px-1.5 py-0.5"
              : "text-xs px-2 py-0.5"}
            ${getChipStyle(f.key)}`}
          data-testid={`chip-format-${f.key}`}
        >
          {getStatusDot(f.key)}
          {size === "small" ? f.short : f.label}
        </Badge>
      ))}
    </div>
  );
}

export function StatusChip({ status }: { status: string }) {
  const configs: Record<string, { label: string; className: string }> = {
    published: { label: "Published", className: "bg-secondary text-accent-ink border-accent-ink/25" },
    draft: { label: "Draft", className: "bg-muted text-muted-foreground border-border" },
    converting: { label: "Converting", className: "bg-amber-50 text-amber-900 border-amber-800/25 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-400/35" },
    review_required: { label: "Review Required", className: "bg-secondary text-foreground border-border" },
    soft_deleted: { label: "Deleted", className: "bg-red-50 text-red-900 border-red-800/25 dark:bg-red-950/60 dark:text-red-200 dark:border-red-400/35" },
    upcoming: { label: "Upcoming", className: "bg-secondary text-foreground border-border" },
    in_progress: { label: "In Progress", className: "bg-amber-50 text-amber-900 border-amber-800/25 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-400/35" },
    completed: { label: "Completed", className: "bg-secondary text-accent-ink border-accent-ink/25" },
    graded: { label: "Graded", className: "bg-secondary text-accent-ink border-accent-ink/25" },
    failed: { label: "Failed", className: "bg-red-50 text-red-900 border-red-800/25 dark:bg-red-950/60 dark:text-red-200 dark:border-red-400/35" },
    ready_for_review: { label: "Ready for Review", className: "bg-secondary text-foreground border-border" },
    active: { label: "Active", className: "bg-secondary text-accent-ink border-accent-ink/25" },
    inactive: { label: "Inactive", className: "bg-muted text-muted-foreground border-border" },
  };

  const config = configs[status] || { label: status, className: "bg-muted text-muted-foreground border-border" };

  return (
    <Badge
      variant="outline"
      className={`no-default-active-elevate font-normal text-xs ${config.className}`}
      data-testid={`chip-status-${status}`}
    >
      {config.label}
    </Badge>
  );
}
