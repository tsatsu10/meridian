import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import LazyDashboardLayout from "@/components/performance/lazy-dashboard-layout";
import { LogTimeForm } from "@/components/time-tracking/log-time-form";
import { TimeEntryList } from "@/components/time-tracking/time-entry-list";
import { TimeTracker } from "@/components/time-tracking/time-tracker";
import { UnbilledPanel } from "@/components/time-tracking/unbilled-panel";
import { Button } from "@/components/ui/button";
import useTimeEntries from "@/hooks/queries/time-entry/use-time-entries";
import useWorkspaceTimezone from "@/hooks/queries/workspace/use-workspace-timezone";
import { useRBACAuth } from "@/lib/permissions";
import { userMessage } from "@/lib/user-message";
import {
  addDays,
  weekBounds,
  weekStart,
  workspaceDay,
} from "@/lib/workspace-day";

function weekLabel(start: string): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
  const at = (d: string) => fmt.format(new Date(`${d}T00:00:00Z`));
  return `${at(start)} – ${at(addDays(start, 6))}`;
}

function TimeEntries({ canLog }: { canLog: boolean }) {
  const tz = useWorkspaceTimezone();
  const { timezone } = tz;
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const thisWeek = timezone
    ? weekStart(workspaceDay(new Date(), timezone))
    : "";
  const start = thisWeek ? addDays(thisWeek, offsetWeeks * 7) : "";
  // Empty bounds keep the query disabled until the zone is known: asking with
  // UTC bounds would fetch the wrong week and then refetch.
  const { from, to } =
    timezone && start ? weekBounds(start, timezone) : { from: "", to: "" };
  const entries = useTimeEntries(from, to);

  return (
    <section aria-labelledby="time-entries-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="time-entries-heading" className="text-lg font-semibold">
          {start
            ? `${offsetWeeks === 0 ? "This week" : "Week of"} · ${weekLabel(start)}`
            : "Time entries"}
        </h2>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOffsetWeeks((w) => w - 1)}
          >
            Previous week
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={offsetWeeks === 0}
            onClick={() => setOffsetWeeks((w) => w + 1)}
          >
            Next week
          </Button>
        </div>
      </div>
      {tz.isError ? (
        <p role="alert" className="text-destructive">
          {userMessage(tz.error, "load your workspace timezone")}
        </p>
      ) : !timezone ? (
        <p className="text-muted-foreground">Loading the workspace timezone</p>
      ) : entries.isError ? (
        <p role="alert" className="text-destructive">
          {userMessage(entries.error, "load your time entries")}
        </p>
      ) : entries.isPending ? (
        <p className="text-muted-foreground">Loading time entries</p>
      ) : (
        <TimeEntryList
          entries={entries.data}
          timezone={timezone}
          canLog={canLog}
        />
      )}
    </section>
  );
}

export function TimePage() {
  const { hasPermission } = useRBACAuth();
  const canTrack = hasPermission("canTrackTime");

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <h1 className="text-2xl font-semibold">Time</h1>
      {canTrack ? (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <TimeTracker />
            <LogTimeForm />
          </div>
          <TimeEntries canLog />
        </>
      ) : (
        <p className="text-muted-foreground">
          Time tracking isn't available for your role.
        </p>
      )}
      <UnbilledPanel />
    </div>
  );
}

function TimeRoute() {
  return (
    <LazyDashboardLayout>
      <TimePage />
    </LazyDashboardLayout>
  );
}

export const Route = createFileRoute("/dashboard/time")({
  component: TimeRoute,
});
