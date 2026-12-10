import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { EngagementDto } from "@/fetchers/clients/types";
import type { RateCardDto } from "@/fetchers/rate-cards/types";
import useRateCards from "@/hooks/queries/rate-cards/use-rate-cards";
import useGetWorkspaceUsers from "@/hooks/queries/workspace-users/use-get-workspace-users";
import { formatMoney } from "@/lib/money";
import { userMessage } from "@/lib/user-message";
import { RateCardForm } from "./rate-card-form";
import { roleLabel } from "./roles";

type Props = {
  workspaceId: string;
  engagement: Pick<EngagementDto, "id" | "name" | "defaultBillRate">;
  /** The CLIENT's currency: every rate on an engagement is in it. */
  currency: string;
  canManageClients: boolean;
};

/**
 * The rates in force on one engagement, each with where it came from. The
 * engagement default (rung 3) lives on the engagement itself; person (rung 1)
 * and role (rung 2) cards live here. A change is a new superseding card.
 */
export function EngagementRates({
  workspaceId,
  engagement,
  currency,
  canManageClients,
}: Props) {
  const headingId = useId();
  const [changing, setChanging] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { data: members = [] } = useGetWorkspaceUsers({ workspaceId });
  const {
    data: cards,
    isPending,
    isError,
    error,
    refetch,
  } = useRateCards(workspaceId, engagement.id);

  const current = (cards ?? []).filter(
    (c) => c.isCurrent && c.engagementId === engagement.id,
  );
  const memberName = (userId: string) => {
    const m = members.find((x) => x.id === userId);
    return m?.name || m?.email || "Unknown person";
  };

  const row = (card: RateCardDto) => {
    const person = card.userId !== null;
    const who = person
      ? memberName(card.userId as string)
      : roleLabel(card.role ?? "");
    const origin = person
      ? "person on this engagement"
      : "role on this engagement";
    return (
      <li key={card.id} className="space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium">{who}</p>
            <p className="text-sm">
              {card.billRate != null
                ? `${formatMoney(card.billRate, currency)}/h`
                : "No bill rate"}
              {" — "}
              {origin}
            </p>
            {canManageClients && card.costRate != null && (
              <p className="text-sm text-muted-foreground">
                {`Cost ${formatMoney(card.costRate, currency)}/h`}
              </p>
            )}
          </div>
          {canManageClients && changing !== card.id && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Change rate for ${who}`}
              onClick={() => {
                setAdding(false);
                setChanging(card.id);
              }}
            >
              Change rate
            </Button>
          )}
        </div>
        {canManageClients && changing === card.id && (
          <RateCardForm
            workspaceId={workspaceId}
            engagementId={engagement.id}
            currency={currency}
            canManageClients
            supersede={card}
            onDone={() => setChanging(null)}
            onCancel={() => setChanging(null)}
          />
        )}
      </li>
    );
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h3 id={headingId} className="text-base font-semibold">
        Rates
      </h3>

      <div className="rounded-md border p-3">
        {engagement.defaultBillRate != null ? (
          <p className="text-sm">
            {`${formatMoney(engagement.defaultBillRate, currency)}/h — engagement default`}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No default rate is set on this engagement.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Edit this one in the engagement's own form. Time falls back to it when
          no person or role rate below applies.
        </p>
      </div>

      {isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : isError ? (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{userMessage(error, "load the rates")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : current.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No person or role rates on this engagement.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">{current.map(row)}</ul>
      )}

      {canManageClients &&
        (adding ? (
          <div className="rounded-md border p-3">
            <RateCardForm
              workspaceId={workspaceId}
              engagementId={engagement.id}
              currency={currency}
              canManageClients
              onDone={() => setAdding(false)}
              onCancel={() => setAdding(false)}
            />
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setChanging(null);
              setAdding(true);
            }}
          >
            Add a person or role rate
          </Button>
        ))}
    </section>
  );
}
