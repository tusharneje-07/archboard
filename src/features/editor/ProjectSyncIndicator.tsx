import type { ProjectSyncStatus } from "@/features/projects/projectSyncRetry";

const syncStates = {
  idle: {
    label: "Local only",
    color: "var(--text-secondary)",
    detail: "Changes remain on this device until sync succeeds.",
  },
  saving: { label: "Saving…", color: "var(--button-hover-color)", detail: "Uploading the latest changes." },
  saved: { label: "Saved", color: "var(--text-secondary)", detail: "The latest changes are saved remotely." },
  offline: {
    label: "Offline",
    color: "var(--text-secondary)",
    detail: "Changes are saved locally. Sync resumes when connectivity returns.",
  },
  retrying: {
    label: "Retrying…",
    color: "var(--button-hover-color)",
    detail: "A temporary error interrupted sync. Retrying with backoff.",
  },
  conflict: {
    label: "Sync conflict",
    color: "var(--button-danger-color)",
    detail: "A newer remote revision exists. Keep your local copy and reload before saving.",
  },
} satisfies Record<ProjectSyncStatus, { label: string; color: string; detail: string }>;

export function ProjectSyncIndicator({ status }: { status: ProjectSyncStatus }) {
  const state = syncStates[status];
  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      title={state.detail}
      className="inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap"
      style={{ color: state.color }}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {state.label}
    </span>
  );
}
