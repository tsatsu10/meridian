import { format, parseISO } from "date-fns";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { EngagementForm } from "@/components/engagements/engagement-form";
import { EngagementRates } from "@/components/rate-cards/engagement-rates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type { EngagementDto } from "@/fetchers/clients/types";
import useArchiveEngagement from "@/hooks/mutations/engagements/use-archive-engagement";
import useRestoreEngagement from "@/hooks/mutations/engagements/use-restore-engagement";
import useGetEngagements from "@/hooks/queries/engagements/use-get-engagements";
import { formatMoney } from "@/lib/money";
import { userMessage } from "@/lib/user-message";
import { ConfirmActionDialog } from "./confirm-archive-dialog";

const TYPE_LABELS: Record<string, string> = {
  retainer: "Retainer",
  fixed_fee: "Fixed fee",
  time_and_materials: "Time and materials",
};
const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  closed: "Closed",
};

function hoursText(seconds: number): string {
  const hours = Math.round((seconds / 3600) * 100) / 100;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/**
 * A contract date is a calendar date ("YYYY-MM-DD"), not an instant. parseISO
 * reads a date-only string as local midnight of that same day, so no time zone
 * moves it; `new Date(d)` would read UTC midnight and show the day before
 * anywhere west of UTC.
 */
function formatDate(date: string): string {
  return format(parseISO(date.slice(0, 10)), "MMM d, yyyy");
}

/** The money that matters for the engagement's type, in the client's currency. */
export function engagementTerms(
  engagement: EngagementDto,
  currency: string,
): string[] {
  const terms: string[] = [];
  if (engagement.type === "retainer") {
    const per = engagement.period === "quarterly" ? "quarter" : "month";
    if (engagement.budgetSeconds != null) {
      terms.push(`${hoursText(engagement.budgetSeconds)} per ${per}`);
    } else if (engagement.budgetAmount != null) {
      terms.push(
        `${formatMoney(engagement.budgetAmount, currency)} per ${per}`,
      );
    }
  } else if (engagement.type === "fixed_fee") {
    if (engagement.budgetAmount != null)
      terms.push(`Total fee ${formatMoney(engagement.budgetAmount, currency)}`);
  } else if (engagement.type === "time_and_materials") {
    if (engagement.defaultBillRate != null)
      terms.push(
        `${formatMoney(engagement.defaultBillRate, currency)} per hour`,
      );
    if (engagement.budgetAmount != null)
      terms.push(
        `Not-to-exceed ${formatMoney(engagement.budgetAmount, currency)}`,
      );
  }
  return terms;
}

type EngagementsSectionProps = {
  workspaceId: string;
  clientId: string;
  currency: string;
  canManageClients: boolean;
};

export function EngagementsSection({
  workspaceId,
  clientId,
  currency,
  canManageClients,
}: EngagementsSectionProps) {
  const headingId = useId();
  const toggleId = useId();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<EngagementDto | "new" | null>(null);
  const [ratesFor, setRatesFor] = useState<EngagementDto | null>(null);
  const [archiving, setArchiving] = useState<EngagementDto | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const archiveEngagement = useArchiveEngagement();
  const restoreEngagement = useRestoreEngagement();
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const {
    data: engagements,
    isPending,
    isError,
    error,
    refetch,
  } = useGetEngagements(workspaceId, { clientId, includeArchived });

  const confirmArchive = async () => {
    if (!archiving) return;
    setArchiveError(null);
    try {
      await archiveEngagement.mutateAsync({
        workspaceId,
        engagementId: archiving.id,
      });
      setArchiving(null);
    } catch (e) {
      setArchiveError(userMessage(e, "archive the engagement"));
    }
  };

  const restore = async (engagement: EngagementDto) => {
    setRestoreError(null);
    try {
      await restoreEngagement.mutateAsync({
        workspaceId,
        engagementId: engagement.id,
      });
    } catch (e) {
      setRestoreError(userMessage(e, "restore the engagement"));
    }
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          Engagements
        </h2>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id={toggleId}
              checked={includeArchived}
              onCheckedChange={setIncludeArchived}
            />
            <Label htmlFor={toggleId}>Show archived engagements</Label>
          </div>
          {canManageClients && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditing("new")}
              leftIcon={<Plus aria-hidden="true" />}
            >
              New engagement
            </Button>
          )}
        </div>
      </div>

      {isPending ? (
        <output aria-label="Loading engagements" className="block space-y-2">
          {[0, 1].map((n) => (
            <Skeleton
              key={n}
              data-testid="engagement-skeleton"
              className="h-16 w-full"
            />
          ))}
        </output>
      ) : isError ? (
        <div role="alert" className="space-y-2">
          <p>{userMessage(error, "load engagements")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry loading engagements
          </Button>
        </div>
      ) : engagements.length === 0 ? (
        <p className="text-muted-foreground">No engagements yet.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {engagements.map((engagement) => {
            const terms = engagementTerms(engagement, currency);
            return (
              <li
                key={engagement.id}
                className="flex flex-wrap items-start justify-between gap-3 p-3"
              >
                <div className="space-y-1">
                  <p className="font-medium">
                    {engagement.name}
                    {engagement.isArchived && (
                      <span className="ml-2 rounded border px-1.5 py-0.5 text-xs text-muted-foreground">
                        Archived
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {TYPE_LABELS[engagement.type] ?? engagement.type}
                    {" · "}
                    {STATUS_LABELS[engagement.status] ?? engagement.status}
                  </p>
                  {terms.length > 0 && (
                    <p className="text-sm">{terms.join(" · ")}</p>
                  )}
                  {(engagement.startsOn || engagement.endsOn) && (
                    <p className="text-sm text-muted-foreground">
                      {engagement.startsOn
                        ? formatDate(engagement.startsOn)
                        : "No start date"}
                      {" to "}
                      {engagement.endsOn
                        ? formatDate(engagement.endsOn)
                        : "open-ended"}
                    </p>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRatesFor(engagement)}
                  aria-label={`Rates for ${engagement.name}`}
                >
                  Rates
                </Button>
                {canManageClients && engagement.isArchived && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={restoreEngagement.isPending}
                    onClick={() => restore(engagement)}
                    aria-label={`Restore ${engagement.name}`}
                  >
                    Restore
                  </Button>
                )}
                {canManageClients && !engagement.isArchived && (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditing(engagement)}
                      aria-label={`Edit ${engagement.name}`}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setArchiveError(null);
                        setArchiving(engagement);
                      }}
                      aria-label={`Archive ${engagement.name}`}
                    >
                      Archive
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {restoreError && (
        <p role="alert" className="text-sm text-destructive">
          {restoreError}
        </p>
      )}

      {ratesFor && (
        <Dialog open onOpenChange={(open) => !open && setRatesFor(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{`Rates for ${ratesFor.name}`}</DialogTitle>
              <DialogDescription>
                Amounts are in {currency}, this client's currency.
              </DialogDescription>
            </DialogHeader>
            <EngagementRates
              workspaceId={workspaceId}
              engagement={ratesFor}
              currency={currency}
              canManageClients={canManageClients}
            />
          </DialogContent>
        </Dialog>
      )}
      {canManageClients && editing && (
        <Dialog open onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editing === "new" ? "New engagement" : "Edit engagement"}
              </DialogTitle>
              <DialogDescription>
                Amounts are in {currency}, this client's currency.
              </DialogDescription>
            </DialogHeader>
            <EngagementForm
              workspaceId={workspaceId}
              clientId={clientId}
              currency={currency}
              engagement={editing === "new" ? undefined : editing}
              onDone={() => setEditing(null)}
              onCancel={() => setEditing(null)}
            />
          </DialogContent>
        </Dialog>
      )}
      {canManageClients && (
        <ConfirmActionDialog
          open={archiving !== null}
          onOpenChange={(open) => !open && setArchiving(null)}
          title="Archive this engagement?"
          description={`${archiving?.name ?? "This engagement"} will be hidden from the list but kept for invoicing history. You can restore it later.`}
          confirmLabel="Archive engagement"
          onConfirm={confirmArchive}
          pending={archiveEngagement.isPending}
          error={archiveError}
        />
      )}
    </section>
  );
}

export default EngagementsSection;
