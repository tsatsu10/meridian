import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ClientForm } from "@/components/clients/client-form";
import { ClientProjectsSection } from "@/components/clients/client-projects-section";
import { ConfirmActionDialog } from "@/components/clients/confirm-archive-dialog";
import { ContactList } from "@/components/clients/contact-list";
import { EngagementsSection } from "@/components/clients/engagements-section";
import LazyDashboardLayout from "@/components/performance/lazy-dashboard-layout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import useArchiveClient from "@/hooks/mutations/clients/use-archive-client";
import useRestoreClient from "@/hooks/mutations/clients/use-restore-client";
import useGetClient from "@/hooks/queries/clients/use-get-client";
import { useRBACAuth } from "@/lib/permissions";
import { userMessage } from "@/lib/user-message";
import useWorkspaceStore from "@/store/workspace";

function Detail({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line">{value}</dd>
    </div>
  );
}

export function ClientDetailPage({ clientId }: { clientId: string }) {
  const { workspace } = useWorkspaceStore();
  const { hasPermission } = useRBACAuth();
  const canManageClients = hasPermission("canManageClients");
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const archiveClient = useArchiveClient();
  const restoreClient = useRestoreClient();
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const {
    data: client,
    isPending,
    isError,
    error,
    refetch,
  } = useGetClient(workspace?.id, clientId);

  const backLink = (
    <Link
      to="/dashboard/clients"
      className="text-sm underline-offset-4 hover:underline focus-visible:underline"
    >
      Back to clients
    </Link>
  );

  if (!workspace) {
    return (
      <div className="space-y-4 p-6">
        {backLink}
        <p className="text-muted-foreground">
          Select a workspace to see this client.
        </p>
      </div>
    );
  }

  if (isPending) {
    return (
      <div className="space-y-4 p-6">
        {backLink}
        <output aria-label="Loading client" className="block space-y-3">
          <Skeleton data-testid="client-skeleton" className="h-8 w-64" />
          <Skeleton data-testid="client-skeleton" className="h-24 w-full" />
        </output>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-4 p-6">
        {backLink}
        <div role="alert" className="space-y-3">
          <p>{userMessage(error, "load this client")}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const confirmArchive = async () => {
    setArchiveError(null);
    try {
      await archiveClient.mutateAsync({
        workspaceId: workspace.id,
        clientId: client.id,
      });
      setArchiving(false);
    } catch (e) {
      setArchiveError(userMessage(e, "archive the client"));
    }
  };

  const confirmRestore = async () => {
    setRestoreError(null);
    try {
      await restoreClient.mutateAsync({
        workspaceId: workspace.id,
        clientId: client.id,
      });
    } catch (e) {
      setRestoreError(userMessage(e, "restore the client"));
    }
  };

  // An archived client is read-only apart from Restore and its own details:
  // the API refuses new engagements on it, and contacts and engagement terms
  // are history until it is restored.
  const canWriteChildren = canManageClients && !client.isArchived;

  return (
    <div className="space-y-8 p-6">
      {backLink}
      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">
              {client.name}
              {client.isArchived && (
                <span className="ml-3 rounded border px-2 py-0.5 align-middle text-sm font-normal text-muted-foreground">
                  Archived
                </span>
              )}
            </h1>
            {client.legalName && (
              <p className="text-muted-foreground">{client.legalName}</p>
            )}
          </div>
          {canManageClients && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit client
              </Button>
              {client.isArchived ? (
                <Button
                  variant="outline"
                  disabled={restoreClient.isPending}
                  onClick={confirmRestore}
                >
                  Restore client
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => {
                    setArchiveError(null);
                    setArchiving(true);
                  }}
                >
                  Archive client
                </Button>
              )}
            </div>
          )}
        </div>
        {client.isArchived && (
          <p className="text-sm text-muted-foreground">
            This client is archived. Restore it to add contacts or engagements.
          </p>
        )}
        {restoreError && (
          <p role="alert" className="text-sm text-destructive">
            {restoreError}
          </p>
        )}
        <dl className="grid gap-3 sm:grid-cols-2">
          <Detail label="Currency" value={client.currency} />
          <Detail label="Billing email" value={client.billingEmail} />
          <Detail label="Billing address" value={client.billingAddress} />
          <Detail label="Tax reference" value={client.taxReference} />
          <Detail label="Notes" value={client.notes} />
        </dl>
      </header>

      <ContactList
        workspaceId={workspace.id}
        clientId={client.id}
        canManageClients={canWriteChildren}
      />
      <EngagementsSection
        workspaceId={workspace.id}
        clientId={client.id}
        currency={client.currency}
        canManageClients={canWriteChildren}
      />
      <ClientProjectsSection workspaceId={workspace.id} clientId={client.id} />

      {canManageClients && (
        <>
          <ClientForm
            open={editing}
            onOpenChange={setEditing}
            workspaceId={workspace.id}
            client={client}
          />
          <ConfirmActionDialog
            open={archiving}
            onOpenChange={setArchiving}
            title="Archive this client?"
            description={`${client.name} will be hidden from the client list. Its engagements and history are kept, and you can restore it later.`}
            confirmLabel="Archive client"
            onConfirm={confirmArchive}
            pending={archiveClient.isPending}
            error={archiveError}
          />
        </>
      )}
    </div>
  );
}

function ClientDetailRoute() {
  const { clientId } = Route.useParams();
  return (
    <LazyDashboardLayout>
      <ClientDetailPage clientId={clientId} />
    </LazyDashboardLayout>
  );
}

export const Route = createFileRoute("/dashboard/clients_/$clientId")({
  component: ClientDetailRoute,
});
