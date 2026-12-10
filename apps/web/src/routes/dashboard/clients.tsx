import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { Plus } from "lucide-react";
import { type ComponentType, type ReactNode, useId, useState } from "react";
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
import { formatMoney } from "@/lib/money";
import { useRBACAuth } from "@/lib/permissions";
import { userMessage } from "@/lib/user-message";
import useWorkspaceStore from "@/store/workspace";

// The detail route (/dashboard/clients/$clientId) is built in Task 14, so it is
// not in the generated route tree yet and a typed <Link> would not compile.
// Task 14: delete this cast and use <Link> directly.
const ClientDetailLink = Link as unknown as ComponentType<{
  to: string;
  params: { clientId: string };
  className?: string;
  children: ReactNode;
}>;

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

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Clients</h1>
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
            <Button onClick={() => setCreating(true)}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              New client
            </Button>
          )}
        </div>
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
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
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
              <TableHead scope="col">Open engagement value</TableHead>
              <TableHead scope="col">Last activity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {clients.map((client) => (
              <TableRow key={client.id}>
                <TableCell>
                  <ClientDetailLink
                    to="/dashboard/clients/$clientId"
                    params={{ clientId: client.id }}
                    className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                  >
                    {client.name}
                  </ClientDetailLink>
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
