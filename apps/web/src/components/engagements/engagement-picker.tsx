import { useId, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import useGetEngagements from "@/hooks/queries/engagements/use-get-engagements";
import { cn } from "@/lib/cn";
import { useRBACAuth } from "@/lib/permissions";
import { userMessage } from "@/lib/user-message";

const SELECT_CLASS =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const UNCHOSEN = "";
const INTERNAL = "__internal__";

/**
 * undefined: not chosen yet. null: "Internal — no client" (a decision, stored
 * as no engagement). string: an engagement id.
 */
export type EngagementChoice = string | null | undefined;

export type EngagementPickerProps = {
  workspaceId: string | undefined;
  value: EngagementChoice;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  id?: string;
  label?: string;
  /** Short guidance under the picker, e.g. why a choice is required. */
  hint?: string;
  /** Server-side message for this field, shown inline with role="alert". */
  error?: string;
};

export function EngagementPicker({
  workspaceId,
  value,
  onChange,
  disabled,
  id,
  label = "Client engagement",
  hint,
  error,
}: EngagementPickerProps) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const hintId = `${baseId}-hint`;
  const errorId = `${baseId}-error`;
  const statusId = `${baseId}-status`;

  // Without canViewClients the server refuses to attach an engagement (403),
  // so never offer one, and never ask for the list.
  const { hasPermission } = useRBACAuth();
  const canViewClients = hasPermission("canViewClients");

  // includeArchived lets us still name the project's current engagement if it
  // has since been closed or archived, or its client archived; every other
  // such engagement is dropped because the server refuses to attach to it.
  const {
    data: engagements,
    isLoading,
    isError,
    error: loadError,
    refetch,
  } = useGetEngagements(canViewClients ? workspaceId : undefined, {
    includeArchived: true,
  });

  const groups = useMemo(() => {
    const byClient = new Map<
      string,
      { id: string; label: string; sortKey: string }[]
    >();
    for (const e of engagements ?? []) {
      const closed = e.status === "closed";
      const isCurrent = e.id === value;
      if ((e.isArchived || closed || e.clientIsArchived) && !isCurrent) {
        continue;
      }
      const suffix = e.isArchived
        ? " (archived)"
        : closed
          ? " (closed)"
          : e.clientIsArchived
            ? " (client archived)"
            : "";
      const list = byClient.get(e.clientName) ?? [];
      list.push({
        id: e.id,
        label: `${e.name}${suffix}`,
        sortKey: e.name.toLowerCase(),
      });
      byClient.set(e.clientName, list);
    }
    return [...byClient.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([clientName, items]) => ({
        clientName,
        items: items.sort((a, b) => a.sortKey.localeCompare(b.sortKey)),
      }));
  }, [engagements, value]);

  const selectValue =
    value === undefined ? UNCHOSEN : value === null ? INTERNAL : value;

  const describedBy =
    [
      error ? errorId : undefined,
      isLoading || isError ? statusId : undefined,
      hint ? hintId : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="space-y-2">
      <Label htmlFor={baseId}>{label}</Label>
      <select
        id={baseId}
        className={cn(SELECT_CLASS, error && "border-destructive")}
        value={selectValue}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) =>
          onChange(e.target.value === INTERNAL ? null : e.target.value)
        }
      >
        <option value={UNCHOSEN} disabled>
          Select an engagement or Internal
        </option>
        <option value={INTERNAL}>Internal — no client</option>
        {!canViewClients && typeof value === "string" && (
          <option value={value}>Linked to an engagement</option>
        )}
        {groups.map((group) => (
          <optgroup key={group.clientName} label={group.clientName}>
            {group.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {canViewClients && isLoading && (
        <output id={statusId} className="block text-sm text-muted-foreground">
          Loading engagements…
        </output>
      )}
      {canViewClients && isError && (
        <div id={statusId} role="alert" className="space-y-2 text-sm">
          <p className="text-destructive">
            {userMessage(loadError, "load engagements")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
          >
            Retry
          </Button>
        </div>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export default EngagementPicker;
