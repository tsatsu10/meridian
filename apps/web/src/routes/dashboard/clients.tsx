import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { ClientForm } from "@/components/clients/client-form";
import LazyDashboardLayout from "@/components/performance/lazy-dashboard-layout";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import useGetClients from "@/hooks/queries/clients/use-get-clients";
import { ApiError } from "@/lib/api-request";
import { formatMoney } from "@/lib/money";
import { useRBACAuth } from "@/lib/permissions";
import { userMessage } from "@/lib/user-message";
import useWorkspaceStore from "@/store/workspace";

function ClientSkeletonRows() {
  return (
    <output aria-label="Loading clients" className="block space-y-2">
      {[0, 1, 2, 3].map((n) => (
        <Skeleton
          key={n}
          data-testid="client-skeleton"
          className="h-12 w-full"
        />
      ))}
    </output>
  );
}

export function ClientsPage() {
  const { workspace } = useWorkspaceStore();
  const { hasPermission } = useRBACAuth();
  const canManageClients = hasPermission("canManageClients");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const toggleId = useId();

  const {
    data: clients,
    isPending,
    isError,
    error,
    refetch,
  } = useGetClients(workspace?.id, { includeArchived });

  // "No clients yet" is only true if there are no archived ones either. Ask
  // for the archived-inclusive list (cached under the toggle's own key) only
  // when the active list came back empty.
  const activeListEmpty =
    !includeArchived && !isPending && !isError && clients.length === 0;
  const { data: everyClient } = useGetClients(workspace?.id, {
    includeArchived: true,
    enabled: activeListEmpty,
  });
  const allArchived = activeListEmpty && (everyClient?.length ?? 0) > 0;

  // A refusal is final for this user: no toggle to flip, nothing to retry.
  const refused = isError && error instanceof ApiError && error.status === 403;

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Clients</h1>
        {!refused && (
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id={toggleId}
                checked={includeArchived}
                onCheckedChange={setIncludeArchived}
              />
              <Label htmlFor={toggleId}>Show archived</Label>
            </div>
            {canManageClients && (
              <Button
                onClick={() => setCreating(true)}
                leftIcon={<Plus aria-hidden="true" />}
              >
                New client
              </Button>
            )}
          </div>
        )}
      </div>

      {!workspace ? (
        <p className="text-muted-foreground">
          Select a workspace to see its clients.
        </p>
      ) : isPending ? (
        <ClientSkeletonRows />
      ) : isError ? (
        <div role="alert" className="space-y-3">
          <p>{userMessage(error, "load clients")}</p>
          {!refused && (
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          )}
        </div>
      ) : allArchived ? (
        <div className="space-y-3 py-12 text-center">
          <p className="text-lg font-medium">
            All clients are archived. Turn on Show archived to see them.
          </p>
        </div>
      ) : clients.length === 0 ? (
        <div className="space-y-3 py-12 text-center">
          <p className="text-lg font-medium">No clients yet</p>
          {canManageClients && (
            <>
              <p className="text-muted-foreground">
                Clients you add appear here with their engagements.
              </p>
              <Button onClick={() => setCreating(true)}>
                Add your first client
              </Button>
            </>
          )}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Engagements</TableHead>
              <TableHead scope="col">Fixed and budgeted value</TableHead>
              <TableHead scope="col">Last activity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {clients.map((client) => (
              <TableRow key={client.id}>
                <TableCell>
                  <Link
                    to="/dashboard/clients/$clientId"
                    params={{ clientId: client.id }}
                    className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                  >
                    {client.name}
                  </Link>
                  {client.isArchived && (
                    <span className="ml-2 rounded border px-1.5 py-0.5 text-xs text-muted-foreground">
                      Archived
                    </span>
                  )}
                </TableCell>
                <TableCell>{client.engagementCount}</TableCell>
                <TableCell>
                  {formatMoney(client.openValueMinor, client.currency)}
                </TableCell>
                <TableCell>
                  <time dateTime={client.lastActivityAt}>
                    {format(new Date(client.lastActivityAt), "MMM d, yyyy")}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {canManageClients && workspace && (
        <ClientForm
          open={creating}
          onOpenChange={setCreating}
          workspaceId={workspace.id}
        />
      )}
    </div>
  );
}

function ClientsRoute() {
  return (
    <LazyDashboardLayout>
      <ClientsPage />
    </LazyDashboardLayout>
  );
}

export const Route = createFileRoute("/dashboard/clients")({
  component: ClientsRoute,
});
