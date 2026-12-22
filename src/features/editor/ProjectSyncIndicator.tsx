import { AlertTriangle, Check, CloudOff, RefreshCw } from "lucide-react";

import type { ProjectSyncStatus } from "@/features/projects/projectSyncRetry";

const syncStates: Record<
  ProjectSyncStatus,
  { Icon: typeof Check; label: string; color: string; detail: string; spinning?: boolean }
> = {
  idle: {
    Icon: CloudOff,
    label: "Local only",
    color: "var(--text-secondary)",
    detail: "Changes remain on this device until sync succeeds.",
  },
  saving: {
    Icon: RefreshCw,
    label: "Saving...",
    color: "var(--button-hover-color)",
    detail: "Saving...",
    spinning: true,
  },
  saved: {
    Icon: Check,
    label: "Saved",
    color: "var(--text-secondary)",
    detail: "Saved",
  },
  offline: {
    Icon: CloudOff,
    label: "Offline",
    color: "var(--text-secondary)",
    detail: "Changes are saved locally. Sync resumes when connectivity returns.",
  },
  retrying: {
    Icon: RefreshCw,
    label: "Retrying",
    color: "var(--button-hover-color)",
    detail: "A temporary error interrupted sync. Retrying with backoff.",
    spinning: true,
  },
  conflict: {
    Icon: AlertTriangle,
    label: "Sync conflict",
    color: "var(--button-danger-color)",
    detail: "A newer remote revision exists. Keep your local copy and reload before saving.",
  },
};

export function ProjectSyncIndicator({ status }: { status: ProjectSyncStatus }) {
  const state = syncStates[status];
  const Icon = state.Icon;
  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={state.label}
      title={state.detail}
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-(--ui-radius) border border-(--control-border) bg-(--surface-panel)"
      style={{ color: state.color }}
    >
      <Icon
        aria-hidden="true"
        size={17}
        strokeWidth={2}
        className={state.spinning ? "animate-spin motion-reduce:animate-none" : undefined}
      />
    </span>
  );
}
