import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { RateCardDto } from "@/fetchers/rate-cards/types";
import useRateCards from "@/hooks/queries/rate-cards/use-rate-cards";
import useGetWorkspaceUsers from "@/hooks/queries/workspace-users/use-get-workspace-users";
import { formatMoney } from "@/lib/money";
import { userMessage } from "@/lib/user-message";
import { RateCardForm } from "./rate-card-form";

type Props = {
  workspaceId: string;
  /**
   * Rate cards carry no currency: they are applied in each client's own
   * currency and never converted. This one only parses and formats the
   * numbers on this screen.
   */
  currency: string;
  canManageClients: boolean;
};

/** Which form is open: the workspace default, a person's change, or an add. */
type Open = "default" | "add" | `change:${string}` | null;

const SELECT_CLASS =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The bottom two rungs of the rate ladder: a person's standard rate (a card
 * with a person and no engagement) and the workspace default (a card with
 * neither). Read-only unless the viewer can manage clients; cost is payroll,
 * so it is shown only to them. A change is always a superseding card.
 */
export function WorkspaceRates({
  workspaceId,
  currency,
  canManageClients,
}: Props) {
  const headingId = useId();
  const pickId = useId();
  const [open, setOpen] = useState<Open>(null);
  const [pickedUser, setPickedUser] = useState("");
  const { data: members = [] } = useGetWorkspaceUsers({ workspaceId });
  const {
    data: cards,
    isPending,
    isError,
    error,
    refetch,
  } = useRateCards(workspaceId);

  const standard = (cards ?? []).filter(
    (c) => c.isCurrent && c.engagementId === null && c.role === null,
  );
  const workspaceDefault = standard.find((c) => c.userId === null);
  const personRates = standard.filter((c) => c.userId !== null);
  const rated = new Set(personRates.map((c) => c.userId));
  const candidates = members.filter((m) => m.id && !rated.has(m.id as string));
  const memberName = (userId: string) => {
    const m = members.find((x) => x.id === userId);
    return m?.name || m?.email || "Unknown person";
  };

  const cost = (card: RateCardDto) =>
    canManageClients && card.costRate != null ? (
      <p className="text-sm text-muted-foreground">
        {`Cost ${formatMoney(card.costRate, currency)}/h`}
      </p>
    ) : null;

  const close = () => {
    setOpen(null);
    setPickedUser("");
  };

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div>
        <h3 id={headingId} className="text-base font-semibold">
          Rates
        </h3>
        <p className="text-sm text-muted-foreground">
          Used in each client's own currency — rates are not converted.
        </p>
        <p className="text-sm text-muted-foreground">
          A rate set here applies to time logged from now on. Time already
          logged keeps the rate it was logged at.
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
      ) : (
        <>
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">Workspace default rate</p>
            {workspaceDefault ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm">
                    {workspaceDefault.billRate != null
                      ? `${formatMoney(workspaceDefault.billRate, currency)}/h`
                      : "No bill rate"}
                    {" — workspace default"}
                  </p>
                  {cost(workspaceDefault)}
                  <p className="text-sm text-muted-foreground">
                    Used when no engagement, person or role rate applies.
                  </p>
                </div>
                {canManageClients && open !== "default" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setOpen("default")}
                  >
                    Change workspace default rate
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  No workspace default rate is set.
                </p>
                {canManageClients && open !== "default" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setOpen("default")}
                  >
                    Set workspace default rate
                  </Button>
                )}
              </div>
            )}
            {canManageClients && open === "default" && (
              <RateCardForm
                workspaceId={workspaceId}
                currency={currency}
                canManageClients
                supersede={workspaceDefault}
                onDone={close}
                onCancel={close}
              />
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Standard rates by person</p>
            {personRates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No one has a standard rate. They use the workspace default.
              </p>
            ) : (
              <ul className="divide-y rounded-md border">
                {personRates.map((card) => {
                  const who = memberName(card.userId as string);
                  return (
                    <li key={card.id} className="space-y-2 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{who}</p>
                          <p className="text-sm">
                            {card.billRate != null
                              ? `${formatMoney(card.billRate, currency)}/h`
                              : "No bill rate"}
                            {" — person standard rate"}
                          </p>
                          {cost(card)}
                        </div>
                        {canManageClients && open !== `change:${card.id}` && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Change standard rate for ${who}`}
                            onClick={() => setOpen(`change:${card.id}`)}
                          >
                            Change rate
                          </Button>
                        )}
                      </div>
                      {canManageClients && open === `change:${card.id}` && (
                        <RateCardForm
                          workspaceId={workspaceId}
                          userId={card.userId as string}
                          currency={currency}
                          canManageClients
                          supersede={card}
                          onDone={close}
                          onCancel={close}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {canManageClients &&
              (open === "add" ? (
                <div className="space-y-3 rounded-md border p-3">
                  <div className="space-y-1">
                    <Label htmlFor={pickId}>Person</Label>
                    <select
                      id={pickId}
                      className={SELECT_CLASS}
                      value={pickedUser}
                      onChange={(e) => setPickedUser(e.target.value)}
                    >
                      <option value="">Choose a person</option>
                      {candidates.map((m) => (
                        <option key={m.id as string} value={m.id as string}>
                          {m.name || m.email}
                        </option>
                      ))}
                    </select>
                  </div>
                  {pickedUser ? (
                    <RateCardForm
                      key={pickedUser}
                      workspaceId={workspaceId}
                      userId={pickedUser}
                      currency={currency}
                      canManageClients
                      onDone={close}
                      onCancel={close}
                    />
                  ) : (
                    <Button variant="outline" size="sm" onClick={close}>
                      Cancel
                    </Button>
                  )}
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setOpen("add")}
                >
                  Add a person rate
                </Button>
              ))}
          </div>
        </>
      )}
    </section>
  );
}
