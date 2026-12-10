import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  CreateRateCardInput,
  RateCardDto,
  SupersedeRateCardInput,
} from "@/fetchers/rate-cards/types";
import useCreateRateCard from "@/hooks/mutations/rate-cards/use-create-rate-card";
import useSupersedeRateCard from "@/hooks/mutations/rate-cards/use-supersede-rate-card";
import useGetWorkspaceUsers from "@/hooks/queries/workspace-users/use-get-workspace-users";
import { ApiError } from "@/lib/api-request";
import { parseMoneyInput } from "@/lib/money";
import { userMessage } from "@/lib/user-message";
import { RATE_ROLES } from "./roles";

/**
 * Scope-generic rate form. The scope is whatever the props say:
 *  - engagementId           -> the user chooses a person or a role on it
 *  - userId (no engagement) -> that person's standard rate
 *  - neither                -> the workspace default rate
 *  - supersede              -> a change to an existing card (scope is fixed)
 * Money is entered in `currency` (the client's, for an engagement) and sent as
 * integer minor units. The cost rate is payroll, so it exists only for callers
 * who can manage clients; everyone else gets no form at all.
 */
export type RateCardFormProps = {
  workspaceId: string;
  engagementId?: string;
  userId?: string;
  currency: string;
  canManageClients: boolean;
  /** Present = change this card by inserting a superseding one (PATCH). */
  supersede?: RateCardDto;
  onDone?: (saved: RateCardDto) => void;
  onCancel?: () => void;
};

type FieldKey = "billRate" | "costRate" | "userId" | "role" | "form";
type Errors = Partial<Record<FieldKey, string>>;
type Target = "person" | "role";

const SELECT_CLASS =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function exponentOf(currency: string): number {
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** Integer minor units -> the text a person would type ("100.00"). */
function minorToInput(minor: number, currency: string): string {
  const exponent = exponentOf(currency);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, "0");
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

export function RateCardForm({
  workspaceId,
  engagementId,
  userId,
  currency,
  canManageClients,
  supersede,
  onDone,
  onCancel,
}: RateCardFormProps) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const { data: members = [] } = useGetWorkspaceUsers({ workspaceId });
  const create = useCreateRateCard();
  const change = useSupersedeRateCard();
  const [target, setTarget] = useState<Target>("person");
  const [pickedUser, setPickedUser] = useState("");
  const [pickedRole, setPickedRole] = useState("");
  const [billRate, setBillRate] = useState(
    supersede?.billRate != null
      ? minorToInput(supersede.billRate, currency)
      : "",
  );
  const [costRate, setCostRate] = useState(
    supersede?.costRate != null
      ? minorToInput(supersede.costRate, currency)
      : "",
  );
  const [errors, setErrors] = useState<Errors>({});

  // Read-only for anyone without write access: rates are shown elsewhere.
  if (!canManageClients) return null;

  const pending = create.isPending || change.isPending;
  const choosing = Boolean(engagementId) && !supersede;

  const describe = (key: FieldKey) =>
    errors[key]
      ? { "aria-invalid": true as const, "aria-describedby": id(`${key}-err`) }
      : {};
  const fieldError = (key: FieldKey) =>
    errors[key] ? (
      <p
        id={id(`${key}-err`)}
        role="alert"
        className="text-sm text-destructive"
      >
        {errors[key]}
      </p>
    ) : null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};

    let bill: number | null = null;
    let cost: number | null = null;
    if (billRate.trim()) {
      bill = parseMoneyInput(billRate, currency);
      if (bill === null)
        next.billRate = `Enter the bill rate as an amount in ${currency}, like 125.00.`;
    }
    if (costRate.trim()) {
      cost = parseMoneyInput(costRate, currency);
      if (cost === null)
        next.costRate = `Enter the cost rate as an amount in ${currency}, like 80.00.`;
    }
    if (!billRate.trim() && !costRate.trim())
      next.billRate = "Enter a bill rate or a cost rate.";
    if (choosing && target === "person" && !pickedUser)
      next.userId = "Choose a person.";
    if (choosing && target === "role" && !pickedRole)
      next.role = "Choose a role.";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    try {
      let saved: RateCardDto;
      if (supersede) {
        const patch: SupersedeRateCardInput = {};
        if (bill !== null) patch.billRate = bill;
        if (cost !== null) patch.costRate = cost;
        saved = await change.mutateAsync({
          workspaceId,
          rateCardId: supersede.id,
          patch,
        });
      } else {
        const input: CreateRateCardInput = { workspaceId };
        if (engagementId) input.engagementId = engagementId;
        if (choosing) {
          if (target === "person") input.userId = pickedUser;
          else input.role = pickedRole;
        } else if (userId) {
          input.userId = userId;
        }
        if (bill !== null) input.billRate = bill;
        if (cost !== null) input.costRate = cost;
        saved = await create.mutateAsync(input);
      }
      onDone?.(saved);
    } catch (error) {
      const fields: Errors = {};
      if (error instanceof ApiError) {
        for (const key of ["billRate", "costRate", "userId", "role"] as const) {
          const message = error.fieldMessage(key);
          if (message) fields[key] = message;
        }
      }
      if (Object.keys(fields).length === 0)
        fields.form = userMessage(error, "save the rate");
      setErrors(fields);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {choosing && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">This rate is for</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={id("target")}
                checked={target === "person"}
                onChange={() => setTarget("person")}
              />
              A person
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={id("target")}
                checked={target === "role"}
                onChange={() => setTarget("role")}
              />
              A role
            </label>
          </div>
        </fieldset>
      )}

      {choosing && target === "person" && (
        <div className="space-y-1">
          <Label htmlFor={id("userId")}>Person</Label>
          <select
            id={id("userId")}
            className={SELECT_CLASS}
            value={pickedUser}
            onChange={(e) => setPickedUser(e.target.value)}
            {...describe("userId")}
          >
            <option value="">Choose a person</option>
            {members
              .filter((m) => m.id)
              .map((m) => (
                <option key={m.id as string} value={m.id as string}>
                  {m.name || m.email}
                </option>
              ))}
          </select>
          {fieldError("userId")}
        </div>
      )}

      {choosing && target === "role" && (
        <div className="space-y-1">
          <Label htmlFor={id("role")}>Role</Label>
          <select
            id={id("role")}
            className={SELECT_CLASS}
            value={pickedRole}
            onChange={(e) => setPickedRole(e.target.value)}
            {...describe("role")}
          >
            <option value="">Choose a role</option>
            {RATE_ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {fieldError("role")}
        </div>
      )}

      <div className="space-y-1">
        <Label
          htmlFor={id("billRate")}
        >{`Bill rate (${currency} per hour)`}</Label>
        <Input
          id={id("billRate")}
          inputMode="decimal"
          value={billRate}
          onChange={(e) => setBillRate(e.target.value)}
          {...describe("billRate")}
        />
        {fieldError("billRate")}
      </div>

      <div className="space-y-1">
        <Label
          htmlFor={id("costRate")}
        >{`Cost rate (${currency} per hour)`}</Label>
        <Input
          id={id("costRate")}
          inputMode="decimal"
          value={costRate}
          onChange={(e) => setCostRate(e.target.value)}
          aria-describedby={
            errors.costRate ? id("costRate-err") : id("costRate-hint")
          }
          aria-invalid={errors.costRate ? true : undefined}
        />
        <p id={id("costRate-hint")} className="text-sm text-muted-foreground">
          What this costs you, not what you charge. Only people who manage
          clients can see it.
        </p>
        {fieldError("costRate")}
      </div>

      <p className="text-sm text-muted-foreground">
        Applies to time logged from now on. Time already logged keeps the rate
        it was logged at.
      </p>

      {errors.form && (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save rate"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
