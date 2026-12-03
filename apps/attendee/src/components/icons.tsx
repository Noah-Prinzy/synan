import type { ReactNode } from "react";

/**
 * The portal's small line icons (2026-12-02 redesign): square-cornered, drawn on a 24 grid in
 * the current text colour. Decorative: every one sits beside a word.
 */
const paths = {
  events: <><rect x="4" y="5" width="16" height="15" /><path d="M4 10h16M8 3v4M16 3v4" /></>,
  pass: <><rect x="4" y="4" width="16" height="16" /><path d="M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 16h3" /></>,
  agenda: <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />,
  updates: <path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" />,
  check: <path d="M5 12l4 4 10-10" />,
  warn: <path d="M12 4l9 16H3zM12 10v4M12 17v.5" />,
  stop: <path d="M6 6l12 12M18 6 6 18" />,
  band: <path d="M4 9h16v6H4zM8 9v6M16 9v6" />,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  /** A photo ID card (the "Bring photo ID" notice). */
  id: <><rect x="3" y="5" width="18" height="14" /><path d="M7 10.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5.5 16c.5-1.4 1.8-2.2 3.5-2.2s3 .8 3.5 2.2M14.5 10h4M14.5 13.5h3" /></>,
} as const;

export type IconName = keyof typeof paths | "live";

export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; className?: string }) {
  if (name === "live") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`}>
        <circle cx="12" cy="12" r="5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "check" ? 2.4 : name === "warn" || name === "stop" ? 2.2 : 1.8}
      className={`shrink-0 ${className}`}
    >
      {paths[name]}
    </svg>
  );
}

export type StatusTone = "ok" | "warn" | "bad" | "quiet";

const toneText: Record<StatusTone, string> = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-destructive",
  quiet: "text-muted-foreground",
};

const toneIcon: Record<StatusTone, IconName> = { ok: "check", warn: "warn", bad: "stop", quiet: "clock" };

/** A status: always an icon and a word, never colour alone ("Live now", "Nearly full", "Ready"). */
export function Status({
  tone = "quiet",
  icon,
  children,
  className = "",
}: {
  tone?: StatusTone;
  icon?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-15 font-semibold ${toneText[tone]} ${className}`}>
      <Icon name={icon ?? toneIcon[tone]} size={16} />
      <span>{children}</span>
    </span>
  );
}
