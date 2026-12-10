import useConfirmEntry from "@/hooks/mutations/time-entry/use-confirm-entry";
import type { TimeEntryWithProject } from "@/fetchers/time-entry/types";
import { userMessage } from "@/lib/user-message";
import { workspaceDay } from "@/lib/workspace-day";
import { Button } from "@/components/ui/button";

/** Hours to one decimal, trailing ".0" dropped: 6.5h, 2h. */
export function formatHours(seconds: number): string {
  return `${Number((seconds / 3600).toFixed(1))}h`;
}

export function formatEntryDuration(seconds: number): string {
  // Round to whole minutes first, then split: rounding the remainder alone
  // turns 3599s into "60m" and 7170s into "1h 60m".
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function dayHeading(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date(`${day}T00:00:00Z`));
}

function EntryRow({ entry }: { entry: TimeEntryWithProject }) {
  const confirm = useConfirmEntry();
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 py-2">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">
          {entry.project.name}
          {entry.taskId && (
            <span className="font-normal text-muted-foreground">
              {" "}
              · linked to a task
            </span>
          )}
        </p>
        {entry.description && <p className="text-sm">{entry.description}</p>}
        <p className="text-sm text-muted-foreground">
          <span>{entry.isBillable ? "Billable" : "Non-billable"}</span>
          {" · "}
          <span>{entry.source === "timer" ? "Timer" : "Manual"}</span>
        </p>
        {entry.needsReview && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p>Needs review — ran longer than a working day</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate({ entryId: entry.id })}
            >
              Confirm
            </Button>
            {confirm.isError && (
              <p role="alert" className="text-destructive">
                {userMessage(confirm.error, "confirm this entry")}
              </p>
            )}
          </div>
        )}
      </div>
      <p className="font-mono tabular-nums">
        {entry.isActive
          ? "Running"
          : formatEntryDuration(entry.durationSeconds)}
      </p>
    </li>
  );
}

export function TimeEntryList({
  entries,
  timezone,
  canLog = true,
}: {
  entries: TimeEntryWithProject[];
  timezone: string;
  /** Whether the viewer may log time; gates the empty-state invitation. */
  canLog?: boolean;
}) {
  if (entries.length === 0) {
    return (
      <p className="text-muted-foreground">
        {canLog
          ? "No time logged for this period. Log your first hour above."
          : "No time entries for this period."}
      </p>
    );
  }

  const byDay = new Map<string, TimeEntryWithProject[]>();
  for (const entry of entries) {
    const day = workspaceDay(new Date(entry.startTime), timezone);
    byDay.set(day, [...(byDay.get(day) ?? []), entry]);
  }
  const days = [...byDay.keys()].sort().reverse();

  return (
    <div className="space-y-4">
      {days.map((day) => {
        const group = byDay.get(day) ?? [];
        const total = group.reduce(
          (sum, e) => sum + (e.isActive ? 0 : e.durationSeconds),
          0,
        );
        return (
          <section
            key={day}
            aria-labelledby={`day-${day}`}
            className="rounded-md border px-4"
          >
            <div className="flex items-baseline justify-between border-b py-2">
              <h3 id={`day-${day}`} className="font-semibold">
                {dayHeading(day)}
              </h3>
              <p>
                <span className="sr-only">Total: </span>
                {formatHours(total)}
              </p>
            </div>
            <ul className="divide-y">
              {group.map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export default TimeEntryList;
