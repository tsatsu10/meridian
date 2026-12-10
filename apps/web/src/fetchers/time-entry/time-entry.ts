import { ApiError, apiRequest, buildQuery } from "@/lib/api-request";
import type {
  LogTimeInput,
  StartTimerInput,
  TimeEntryContext,
  TimeEntryDto,
  TimeEntryWithProject,
  UnbilledGroupBy,
  UnbilledRow,
} from "./types";

export function getRunningTimer() {
  return apiRequest<TimeEntryWithProject | null>("/time-entry/running");
}

export function startTimer(input: StartTimerInput) {
  return apiRequest<TimeEntryDto>("/time-entry/start", {
    method: "POST",
    body: input,
  });
}

/**
 * Resolves null when nothing was running (the server answers 404): the timer
 * is already stopped, which is what the caller wanted. Every other failure
 * throws.
 */
export async function stopTimer(): Promise<TimeEntryDto | null> {
  try {
    return await apiRequest<TimeEntryDto>("/time-entry/stop", {
      method: "POST",
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function logTime(input: LogTimeInput) {
  return apiRequest<TimeEntryDto>("/time-entry/log", {
    method: "POST",
    body: input,
  });
}

export function confirmEntry(entryId: string) {
  return apiRequest<TimeEntryDto>(
    `/time-entry/${encodeURIComponent(entryId)}/confirm`,
    { method: "POST" },
  );
}

export function getTimeEntries(from: string, to: string) {
  return apiRequest<TimeEntryWithProject[]>(
    `/time-entry${buildQuery({ from, to })}`,
  );
}

export function getUnbilledValue(
  workspaceId: string,
  groupBy: UnbilledGroupBy,
) {
  return apiRequest<UnbilledRow[]>(
    `/time-entry/unbilled${buildQuery({ workspaceId, groupBy })}`,
  );
}

/** Readable by anyone who can track time, unlike the workspace settings. */
export function getTimeEntryContext(workspaceId: string) {
  return apiRequest<TimeEntryContext>(
    `/time-entry/context${buildQuery({ workspaceId })}`,
  );
}
