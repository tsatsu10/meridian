import { useId, useState } from "react";
import type { UnbilledGroupBy } from "@/fetchers/time-entry/types";
import useUnbilledValue from "@/hooks/queries/time-entry/use-unbilled-value";
import { useRBACAuth } from "@/lib/permissions";
import { formatMoney } from "@/lib/money";
import { userMessage } from "@/lib/user-message";
import useWorkspaceStore from "@/store/workspace";

function hours(seconds: number): string {
  return `${(seconds / 3600).toFixed(1)}h`;
}

function UnbilledTable({
  workspaceId,
  groupBy,
  canManage,
  onGroupBy,
}: {
  workspaceId: string;
  groupBy: UnbilledGroupBy;
  canManage: boolean;
  onGroupBy: (g: UnbilledGroupBy) => void;
}) {
  const ids = useId();
  const selectId = `${ids}-group`;
  const headingId = `${ids}-heading`;
  const query = useUnbilledValue(workspaceId, groupBy);
  const label = {
    client: "Client",
    engagement: "Engagement",
    person: "Person",
  }[groupBy];

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-lg font-semibold">
          Unbilled
        </h2>
        <div className="flex items-center gap-2">
          <label htmlFor={selectId} className="text-sm font-medium">
            Group by
          </label>
          <select
            id={selectId}
            value={groupBy}
            onChange={(e) => onGroupBy(e.target.value as UnbilledGroupBy)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="client">Client</option>
            <option value="engagement">Engagement</option>
            {canManage && <option value="person">Person</option>}
          </select>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Billable time not yet invoiced. Entries flagged for review are excluded
        until confirmed.
      </p>
      {query.isError ? (
        <p role="alert" className="text-destructive">
          {userMessage(query.error, "load unbilled time")}
        </p>
      ) : query.isPending ? (
        <p className="text-muted-foreground">Loading unbilled time</p>
      ) : query.data.length === 0 ? (
        <p className="text-muted-foreground">No unbilled time.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="py-2 pr-4 font-medium">
                {label}
              </th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">
                Hours
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {query.data.map((row) => (
              <tr key={`${row.id}-${row.currency}`} className="border-b">
                <th scope="row" className="py-2 pr-4 text-left font-normal">
                  {row.name}
                </th>
                <td className="py-2 pr-4 text-right tabular-nums">
                  {hours(row.seconds)}
                  {row.unpricedSeconds > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {hours(row.unpricedSeconds)} without a rate
                    </span>
                  )}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {formatMoney(row.amount, row.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function UnbilledPanel() {
  const { hasPermission } = useRBACAuth();
  const workspaceId = useWorkspaceStore((s) => s.workspace?.id);
  const [groupBy, setGroupBy] = useState<UnbilledGroupBy>("client");
  const canView = hasPermission("canViewClients");
  const canManage = hasPermission("canManageClients");

  if (!canView || !workspaceId) return null;
  return (
    <UnbilledTable
      workspaceId={workspaceId}
      groupBy={!canManage && groupBy === "person" ? "client" : groupBy}
      canManage={canManage}
      onGroupBy={setGroupBy}
    />
  );
}
