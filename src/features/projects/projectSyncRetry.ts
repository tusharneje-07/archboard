import { Cause, Schedule } from "effect";

import { ProjectRequestError } from "./projectRequest";

export type ProjectSyncStatus = "idle" | "saving" | "saved" | "offline" | "retrying" | "conflict";
export const projectSyncRetrySchedule = Schedule.exponential(500).pipe(Schedule.jittered);
export const PROJECT_SYNC_RETRIES = 4;

export function isRetryableProjectError(error: unknown) {
  if (Cause.isTimeoutError(error)) {
    return true;
  }
  if (!(error instanceof ProjectRequestError)) {
    return false;
  }
  return (
    error.kind === "network" ||
    error.status === 429 ||
    (error.status !== undefined && error.status >= 500 && error.status <= 599)
  );
}

export function projectFailureStatus(error: unknown): ProjectSyncStatus {
  if (error instanceof ProjectRequestError && error.status === 409) {
    return "conflict";
  }
  return error instanceof ProjectRequestError && error.kind === "network" ? "offline" : "idle";
}
