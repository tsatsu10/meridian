import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import useLogTime from "@/hooks/mutations/time-entry/use-log-time";
import useWorkspaceTimezone from "@/hooks/queries/workspace/use-workspace-timezone";
import { ApiError } from "@/lib/api-request";
import { userMessage } from "@/lib/user-message";
import { workspaceDay } from "@/lib/workspace-day";
import { useProjectOptions, useProjectTaskOptions } from "./project-options";

const MAX_SECONDS = 24 * 3600;

/**
 * Reads "2.5" (decimal hours) or "2:30" (hours:minutes) as whole seconds.
 * Returns null when it is not one of those, or is not positive.
 */
export function parseHours(text: string): number | null {
  const t = text.trim();
  let seconds: number;
  const hm = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (hm) {
    seconds = Number(hm[1]) * 3600 + Number(hm[2]) * 60;
  } else if (/^\d+([.,]\d+)?$/.test(t)) {
    seconds = Math.round(Number(t.replace(",", ".")) * 3600);
  } else {
    return null;
  }
  return seconds > 0 ? seconds : null;
}

const fieldClass =
  "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring";

export function LogTimeForm({
  projectId: initialProjectId = "",
}: { projectId?: string }) {
  const ids = useId();
  const id = (name: string) => `${ids}-${name}`;

  const tz = useWorkspaceTimezone();
  const timezone = tz.timezone;
  const { projects } = useProjectOptions();
  const logTime = useLogTime();

  const [projectId, setProjectId] = useState(initialProjectId);
  const [taskId, setTaskId] = useState("");
  const [dayOverride, setDayOverride] = useState<string | null>(null);
  const [duration, setDuration] = useState("");
  const [description, setDescription] = useState("");
  const [billableOverride, setBillableOverride] = useState<boolean | null>(
    null,
  );
  const [durationProblem, setDurationProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const { tasks } = useProjectTaskOptions(projectId);

  const day =
    dayOverride ?? (timezone ? workspaceDay(new Date(), timezone) : "");
  const project = projects.find((p) => p.id === projectId);
  const projectKnown = !!project;
  const internal = projectKnown && !project.engagementId;
  const billable = internal ? false : (billableOverride ?? projectKnown);

  const apiError = logTime.error instanceof ApiError ? logTime.error : null;
  const fieldError = (field: string) =>
    field === "durationSeconds"
      ? (durationProblem ?? apiError?.fieldMessage(field))
      : apiError?.fieldMessage(field);
  const unattributed =
    logTime.isError && !(apiError && apiError.fieldErrors.length > 0)
      ? userMessage(logTime.error, "log time")
      : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    logTime.reset();
    if (!timezone) return;
    const seconds = parseHours(duration);
    if (seconds === null) {
      setDurationProblem("Enter hours like 2.5 or 2:30.");
      return;
    }
    if (seconds > MAX_SECONDS) {
      setDurationProblem("A single entry cannot be longer than 24 hours.");
      return;
    }
    setDurationProblem(null);
    logTime.mutate(
      {
        projectId,
        ...(taskId ? { taskId } : {}),
        durationSeconds: seconds,
        on: day,
        ...(description.trim() ? { description: description.trim() } : {}),
        isBillable: billable,
      },
      {
        onSuccess: () => {
          setAnnouncement(
            `Logged ${Number((seconds / 3600).toFixed(2))}h on ${project?.name ?? "the project"}.`,
          );
          setDuration("");
          setDescription("");
          setTaskId("");
        },
      },
    );
  };

  const err = (field: string, name: string) => {
    const message = fieldError(field);
    return {
      "aria-invalid": message ? true : undefined,
      "aria-describedby": message ? id(`${name}-error`) : undefined,
    } as const;
  };
  const errorText = (field: string, name: string) => {
    const message = fieldError(field);
    return message ? (
      <p id={id(`${name}-error`)} className="text-sm text-destructive">
        {message}
      </p>
    ) : null;
  };

  return (
    <form
      aria-label="Log time"
      onSubmit={submit}
      className="space-y-3 rounded-md border p-4"
    >
      <output aria-live="polite" className="text-sm text-muted-foreground">
        {announcement}
      </output>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id("project")} className="text-sm font-medium">
            Project
          </label>
          <select
            id={id("project")}
            required
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setTaskId("");
              setBillableOverride(null);
            }}
            className={fieldClass}
            {...err("projectId", "project")}
          >
            <option value="">Choose a project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {errorText("projectId", "project")}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={id("task")} className="text-sm font-medium">
            Task (optional)
          </label>
          <select
            id={id("task")}
            value={taskId}
            onChange={(e) => setTaskId(e.target.value)}
            disabled={!projectId}
            className={fieldClass}
            {...err("taskId", "task")}
          >
            <option value="">No specific task</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          {errorText("taskId", "task")}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={id("duration")} className="text-sm font-medium">
            Duration (hours, like 2.5 or 2:30)
          </label>
          <Input
            id={id("duration")}
            inputMode="decimal"
            autoComplete="off"
            required
            value={duration}
            onChange={(e) => {
              setDuration(e.target.value);
              setDurationProblem(null);
            }}
            {...err("durationSeconds", "duration")}
          />
          {errorText("durationSeconds", "duration")}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={id("date")} className="text-sm font-medium">
            Date (workspace time{timezone ? `, ${timezone}` : ""})
          </label>
          <Input
            id={id("date")}
            type="date"
            required
            disabled={!timezone}
            value={day}
            onChange={(e) => setDayOverride(e.target.value)}
            {...err("on", "date")}
          />
          {errorText("on", "date")}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={id("description")} className="text-sm font-medium">
          What did you work on? (optional)
        </label>
        <Input
          id={id("description")}
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
          {...err("description", "description")}
        />
        {errorText("description", "description")}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <input
            id={id("billable")}
            type="checkbox"
            checked={billable}
            disabled={!projectKnown || internal}
            onChange={(e) => setBillableOverride(e.target.checked)}
            aria-describedby={id("billable-hint")}
            className="h-4 w-4"
          />
          <label htmlFor={id("billable")} className="text-sm font-medium">
            Billable
          </label>
        </div>
        <p id={id("billable-hint")} className="text-sm text-muted-foreground">
          {internal
            ? "Internal project — no client to bill"
            : projectKnown
              ? "Counts toward what you can invoice this client."
              : "Choose a project first."}
        </p>
        {errorText("isBillable", "billable")}
      </div>

      {tz.isLoading && (
        <p className="text-sm text-muted-foreground">
          Loading the workspace timezone
        </p>
      )}
      {tz.isError && (
        <p role="alert" className="text-sm text-destructive">
          {userMessage(tz.error, "load your workspace timezone")}
        </p>
      )}

      {unattributed && (
        <p role="alert" className="text-sm text-destructive">
          {unattributed}
        </p>
      )}

      <Button
        type="submit"
        disabled={!projectId || !timezone || logTime.isPending}
      >
        Log time
      </Button>
    </form>
  );
}

export default LogTimeForm;
