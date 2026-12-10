import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import useStartTimer from "@/hooks/mutations/time-entry/use-start-timer";
import useStopTimer from "@/hooks/mutations/time-entry/use-stop-timer";
import useRunningTimer from "@/hooks/queries/time-entry/use-running-timer";
import { cn } from "@/lib/cn";
import { userMessage } from "@/lib/user-message";
import { useProjectOptions, useProjectTaskOptions } from "./project-options";

export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Re-renders each second while `active`. The value is only a render trigger. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function TimeTracker({
  variant = "full",
}: {
  variant?: "full" | "compact";
}) {
  const compact = variant === "compact";
  const ids = useId();
  const projectFieldId = `${ids}-project`;
  const descriptionFieldId = `${ids}-description`;
  const taskFieldId = `${ids}-task`;

  const runningQuery = useRunningTimer();
  const { projects, query: projectsQuery } = useProjectOptions();
  const startTimer = useStartTimer();
  const stopTimer = useStopTimer();

  const running = runningQuery.data ?? null;
  const now = useNow(!!running);

  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [description, setDescription] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const { tasks } = useProjectTaskOptions(projectId);
  const elapsed = running
    ? formatElapsed((now - Date.parse(running.startTime)) / 1000)
    : null;

  const begin = () => {
    const input = {
      projectId,
      ...(taskId ? { taskId } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
    };
    const name = projects.find((p) => p.id === projectId)?.name;
    startTimer.mutate(input, {
      onSuccess: () => {
        setConfirming(false);
        setDescription("");
        setTaskId("");
        setAnnouncement(`Timer started${name ? ` on ${name}` : ""}.`);
      },
      onError: () => setConfirming(false),
    });
  };

  const onStartClick = () => {
    stopTimer.reset();
    startTimer.reset();
    if (running) {
      setConfirming(true);
      return;
    }
    begin();
  };

  const onStopClick = () => {
    startTimer.reset();
    stopTimer.mutate(undefined, {
      onSuccess: () => setAnnouncement("Timer stopped."),
    });
  };

  const busy = startTimer.isPending || stopTimer.isPending;
  const errorText = runningQuery.isError
    ? userMessage(runningQuery.error, "load the running timer")
    : startTimer.isError
      ? userMessage(startTimer.error, "start the timer")
      : stopTimer.isError
        ? userMessage(stopTimer.error, "stop the timer")
        : projectsQuery.isError
          ? userMessage(projectsQuery.error, "load projects")
          : null;

  return (
    <section
      aria-label="Time tracker"
      className={cn(
        compact
          ? "flex flex-wrap items-center gap-2 text-sm"
          : "space-y-3 rounded-md border p-4",
      )}
    >
      {/* Announces state changes only; the ticking clock lives outside it. */}
      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>

      {running ? (
        <div className="flex flex-wrap items-center gap-2">
          <p>
            Running on <strong>{running.project.name}</strong>
            <span aria-hidden="true"> — </span>
            <span className="sr-only"> for </span>
            <span className="font-mono tabular-nums">{elapsed}</span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onStopClick}
            disabled={busy}
          >
            Stop timer
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {runningQuery.isPending ? "Loading timer" : "No timer running"}
        </p>
      )}

      <div
        className={cn(
          compact ? "flex items-center gap-2" : "grid gap-2 sm:grid-cols-2",
        )}
      >
        <div className="flex flex-col gap-1">
          <label
            htmlFor={projectFieldId}
            className={cn(compact ? "sr-only" : "text-sm font-medium")}
          >
            Project
          </label>
          <select
            id={projectFieldId}
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setTaskId("");
              setConfirming(false);
            }}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="">Choose a project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {!compact && (
          <div className="flex flex-col gap-1">
            <label htmlFor={taskFieldId} className="text-sm font-medium">
              Task (optional)
            </label>
            <select
              id={taskFieldId}
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              disabled={!projectId}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">No specific task</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {!compact && (
          <div className="flex flex-col gap-1">
            <label htmlFor={descriptionFieldId} className="text-sm font-medium">
              What are you working on? (optional)
            </label>
            <Input
              id={descriptionFieldId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
            />
          </div>
        )}

        <Button
          type="button"
          size="sm"
          onClick={onStartClick}
          disabled={!projectId || busy || runningQuery.isPending}
        >
          Start
        </Button>
      </div>

      {confirming && running && (
        <fieldset className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 p-2">
          <legend className="sr-only">Confirm switching timer</legend>
          <p>
            Starting this will stop the timer running on {running.project.name}.
          </p>
          <Button type="button" size="sm" onClick={begin} disabled={busy}>
            Switch timer
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </Button>
        </fieldset>
      )}

      {errorText && (
        <p role="alert" className="text-sm text-destructive">
          {errorText}
        </p>
      )}
    </section>
  );
}

export default TimeTracker;
