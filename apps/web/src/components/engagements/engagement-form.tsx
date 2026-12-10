import { type FormEvent, type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type {
  CreateEngagementInput,
  EngagementDto,
  UpdateEngagementInput,
} from "@/fetchers/clients/types";
import useCreateEngagement from "@/hooks/mutations/engagements/use-create-engagement";
import useUpdateEngagement from "@/hooks/mutations/engagements/use-update-engagement";
import { ApiError } from "@/lib/api-request";
import { parseMoneyInput } from "@/lib/money";
import { userMessage } from "@/lib/user-message";

type EngagementType = "retainer" | "fixed_fee" | "time_and_materials";
type BudgetKind = "hours" | "amount";

export type EngagementFormProps = {
  workspaceId: string;
  clientId: string;
  /** The CLIENT's currency: money is entered and shown in it. */
  currency: string;
  /** Present = edit this engagement (PATCH); absent = create one (POST). */
  engagement?: EngagementDto;
  /** Called with the saved engagement after a successful save. */
  onDone?: (saved: EngagementDto) => void;
  /** When given, a Cancel button is shown. */
  onCancel?: () => void;
};

type FieldKey =
  | "name"
  | "status"
  | "startsOn"
  | "endsOn"
  | "rounding"
  | "notes"
  | "period"
  | "budget" // a retainer's hours or amount
  | "amount" // fixed fee total / T&M cap
  | "rollover"
  | "cap"
  | "rate";
type Errors = Partial<Record<FieldKey, string>>;

const TYPES: { value: EngagementType; label: string; help: string }[] = [
  {
    value: "retainer",
    label: "Retainer",
    help: "A budget that renews every month or quarter.",
  },
  {
    value: "fixed_fee",
    label: "Fixed fee",
    help: "One agreed price for the whole piece of work.",
  },
  {
    value: "time_and_materials",
    label: "Time and materials",
    help: "Billed by the hour at an agreed rate.",
  },
];

const ROUNDING_CHOICES = [
  { value: "0", label: "Don't round" },
  { value: "6", label: "6 minutes" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "60", label: "60 minutes" },
];

const MAX_INT = 2147483647;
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

/** Integer minor units -> the plain text a person would type ("5000.00"). */
function minorToInput(minor: number, currency: string): string {
  const exponent = exponentOf(currency);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, "0");
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/**
 * "37.5" -> 135000 seconds, exactly (BigInt, no float multiplication). Returns
 * null for anything that is not a plain decimal or needs finer than a second.
 */
export function parseHoursInput(text: string): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  const scaled = BigInt(match[1] + fraction) * 3600n;
  const divisor = 10n ** BigInt(fraction.length);
  if (scaled % divisor !== 0n) return null;
  const seconds = scaled / divisor;
  if (seconds > BigInt(MAX_INT)) return null;
  return Number(seconds);
}

/** Seconds -> hours text; best effort when it is not a finite decimal. */
function secondsToHoursText(seconds: number): string {
  if (seconds % 3600 === 0) return String(seconds / 3600);
  const exact = [1, 2, 3, 4].map((digits) => (seconds / 3600).toFixed(digits));
  return (
    exact.find((text) => parseHoursInput(text) === seconds) ??
    (seconds / 3600).toFixed(4)
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

function Field({
  label,
  htmlFor,
  required,
  hint,
  hintId,
  error,
  errorId,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string;
  errorId: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </Label>
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {children}
      <FieldError id={errorId} message={error} />
    </div>
  );
}

export function EngagementForm({
  workspaceId,
  clientId,
  currency,
  engagement,
  onDone,
  onCancel,
}: EngagementFormProps) {
  const baseId = useId();
  const isEdit = Boolean(engagement);
  const createEngagement = useCreateEngagement();
  const updateEngagement = useUpdateEngagement();
  const pending = createEngagement.isPending || updateEngagement.isPending;

  const initialHours =
    engagement?.budgetSeconds != null
      ? secondsToHoursText(engagement.budgetSeconds)
      : "";
  const initialCap =
    engagement?.rolloverCapSeconds != null
      ? secondsToHoursText(engagement.rolloverCapSeconds)
      : "";

  const [type, setType] = useState<EngagementType | "">(
    (engagement?.type as EngagementType | undefined) ?? "",
  );
  const [name, setName] = useState(engagement?.name ?? "");
  const [status, setStatus] = useState(engagement?.status ?? "draft");
  // Calendar dates arrive as "YYYY-MM-DD", the date input's own format.
  const [startsOn, setStartsOn] = useState(engagement?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(engagement?.endsOn ?? "");
  const [rounding, setRounding] = useState(
    String(engagement?.roundingIncrementMinutes ?? 0),
  );
  const [notes, setNotes] = useState(engagement?.notes ?? "");
  const [rate, setRate] = useState(
    engagement?.defaultBillRate != null
      ? minorToInput(engagement.defaultBillRate, currency)
      : "",
  );
  const [period, setPeriod] = useState(
    engagement?.period === "quarterly" ? "quarterly" : "monthly",
  );
  const [budgetKind, setBudgetKind] = useState<BudgetKind>(
    engagement?.type === "retainer" &&
      engagement.budgetSeconds == null &&
      engagement.budgetAmount != null
      ? "amount"
      : "hours",
  );
  const [hours, setHours] = useState(initialHours);
  const [amount, setAmount] = useState(
    engagement?.budgetAmount != null
      ? minorToInput(engagement.budgetAmount, currency)
      : "",
  );
  const [rollover, setRollover] = useState(
    engagement && engagement.rollover !== "none"
      ? engagement.rollover
      : "expire",
  );
  const [cap, setCap] = useState(initialCap);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const idOf = (key: string) => `${baseId}-${key}`;
  const errorIdOf = (key: string) => `${baseId}-${key}-error`;
  const hintIdOf = (key: string) => `${baseId}-${key}-hint`;
  const describe = (key: FieldKey, hint?: boolean) => {
    const ids = [
      hint ? hintIdOf(key) : null,
      errors[key] ? errorIdOf(key) : null,
    ]
      .filter(Boolean)
      .join(" ");
    return {
      id: idOf(key),
      "aria-invalid": errors[key] ? (true as const) : undefined,
      "aria-describedby": ids || undefined,
    };
  };

  function chooseType(next: string) {
    if (next === type) return;
    setType(next as EngagementType);
    // The old type's money does not carry over: the API clears it on a type
    // change and a fixed fee requires it, so the person enters it again.
    setAmount("");
    setErrors({});
    setFormError(null);
  }

  /** Reads the fields into a payload, or collects every error at once. */
  function build(): { errors: Errors; terms: UpdateEngagementInput } {
    const found: Errors = {};
    const terms: UpdateEngagementInput = {};
    if (!type) return { errors: found, terms };
    const empty = isEdit ? null : undefined;

    const trimmedName = name.trim();
    if (!trimmedName) found.name = "Give the engagement a name.";
    if (startsOn && endsOn && endsOn < startsOn) {
      found.endsOn = "The end date cannot be before the start date.";
    }
    const money = (
      text: string,
      key: FieldKey,
      required: boolean,
      requiredMessage: string,
    ): number | null | undefined => {
      if (!text.trim()) {
        if (required) found[key] = requiredMessage;
        return empty;
      }
      const minor = parseMoneyInput(text, currency);
      if (minor === null || minor > MAX_INT) {
        const exponent = exponentOf(currency);
        found[key] =
          exponent === 0
            ? `Enter a whole amount in ${currency}, like 5,000.`
            : `Enter an amount in ${currency}, like 5,000.00 (up to ${exponent} decimal places).`;
        return undefined;
      }
      return minor;
    };
    const hoursValue = (
      text: string,
      initial: string,
      original: number | null | undefined,
      key: FieldKey,
      required: boolean,
      requiredMessage: string,
    ): number | null | undefined => {
      if (!text.trim()) {
        if (required) found[key] = requiredMessage;
        return empty;
      }
      // An untouched pre-filled value keeps its exact stored seconds.
      if (text === initial && original != null) return original;
      const seconds = parseHoursInput(text);
      if (seconds === null) {
        found[key] =
          "Enter hours as a number, like 37.5. It can't be finer than a whole second.";
        return undefined;
      }
      return seconds;
    };

    const rateValue = money(
      rate,
      "rate",
      type === "time_and_materials",
      "Set the hourly rate.",
    );

    terms.name = trimmedName;
    terms.type = type;
    terms.status = status;
    terms.startsOn = startsOn || empty;
    terms.endsOn = endsOn || empty;
    terms.roundingIncrementMinutes = Number(rounding);
    terms.notes = notes.trim() || empty;
    terms.defaultBillRate = rateValue;

    if (type === "retainer") {
      terms.period = period;
      terms.rollover = rollover;
      if (budgetKind === "hours") {
        terms.budgetSeconds = hoursValue(
          hours,
          initialHours,
          engagement?.budgetSeconds,
          "budget",
          true,
          "Give the retainer an hours budget.",
        );
        terms.budgetAmount = empty;
      } else {
        terms.budgetAmount = money(
          amount,
          "budget",
          true,
          "Give the retainer an amount budget.",
        );
        terms.budgetSeconds = empty;
      }
      terms.rolloverCapSeconds =
        rollover === "carry_capped"
          ? hoursValue(
              cap,
              initialCap,
              engagement?.rolloverCapSeconds,
              "cap",
              true,
              "Set the most hours that may carry over.",
            )
          : empty;
    } else if (type === "fixed_fee") {
      terms.budgetAmount = money(
        amount,
        "amount",
        true,
        "Give the fixed fee its total.",
      );
    } else {
      terms.budgetAmount = money(amount, "amount", false, "");
    }
    return { errors: found, terms };
  }

  function showServerError(error: unknown) {
    const next: Errors = {};
    if (error instanceof ApiError) {
      const target: Record<string, FieldKey> = {
        name: "name",
        status: "status",
        startsOn: "startsOn",
        endsOn: "endsOn",
        roundingIncrementMinutes: "rounding",
        notes: "notes",
        period: "period",
        budget: "budget",
        budgetSeconds: "budget",
        budgetAmount: type === "retainer" ? "budget" : "amount",
        rollover: "rollover",
        rolloverCapSeconds: "cap",
        defaultBillRate: "rate",
      };
      for (const { field, message } of error.fieldErrors) {
        const key = target[field];
        if (key && !next[key]) next[key] = message;
      }
    }
    setErrors(next);
    setFormError(
      Object.keys(next).length
        ? null
        : userMessage(error, "save the engagement"),
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const { errors: found, terms } = build();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const handlers = { onSuccess: onDone, onError: showServerError };
    if (engagement) {
      updateEngagement.mutate(
        { workspaceId, engagementId: engagement.id, patch: terms },
        handlers,
      );
    } else {
      createEngagement.mutate(
        { workspaceId, input: { ...terms, clientId } as CreateEngagementInput },
        handlers,
      );
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {type && (
        <p className="text-sm text-muted-foreground">
          Fields marked * are required.
        </p>
      )}
      <div className="space-y-2">
        <Label id={idOf("type-label")}>Type of engagement</Label>
        <RadioGroup
          aria-labelledby={idOf("type-label")}
          value={type}
          onValueChange={chooseType}
          className="gap-3"
        >
          {TYPES.map((option) => (
            <div key={option.value} className="flex items-start gap-3">
              <RadioGroupItem
                id={idOf(`type-${option.value}`)}
                value={option.value}
                aria-describedby={idOf(`type-${option.value}-help`)}
                className="mt-1"
              />
              <div>
                <Label htmlFor={idOf(`type-${option.value}`)}>
                  {option.label}
                </Label>
                <p
                  id={idOf(`type-${option.value}-help`)}
                  className="text-sm text-muted-foreground"
                >
                  {option.help}
                </p>
              </div>
            </div>
          ))}
        </RadioGroup>
      </div>

      {type && (
        <>
          <Field
            label="Name"
            htmlFor={idOf("name")}
            required
            error={errors.name}
            errorId={errorIdOf("name")}
          >
            <Input
              {...describe("name")}
              aria-required="true"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </Field>

          {type === "retainer" && (
            <>
              <Field
                label="Billing period"
                htmlFor={idOf("period")}
                required
                error={errors.period}
                errorId={errorIdOf("period")}
              >
                <select
                  {...describe("period")}
                  aria-required="true"
                  className={SELECT_CLASS}
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                </select>
              </Field>

              <div className="space-y-2">
                <Label id={idOf("kind-label")}>
                  Budget for each period is set as
                </Label>
                <RadioGroup
                  aria-labelledby={idOf("kind-label")}
                  value={budgetKind}
                  onValueChange={(v) => {
                    setBudgetKind(v as BudgetKind);
                    setErrors((e) => ({ ...e, budget: undefined }));
                  }}
                  className="gap-2"
                >
                  <div className="flex items-center gap-3">
                    <RadioGroupItem id={idOf("kind-hours")} value="hours" />
                    <Label htmlFor={idOf("kind-hours")}>
                      A number of hours
                    </Label>
                  </div>
                  <div className="flex items-center gap-3">
                    <RadioGroupItem id={idOf("kind-amount")} value="amount" />
                    <Label htmlFor={idOf("kind-amount")}>
                      An amount of money
                    </Label>
                  </div>
                </RadioGroup>
              </div>

              {budgetKind === "hours" ? (
                <Field
                  label="Hours each period"
                  htmlFor={idOf("budget")}
                  required
                  hint="For example 37.5. Renews every period."
                  hintId={hintIdOf("budget")}
                  error={errors.budget}
                  errorId={errorIdOf("budget")}
                >
                  <Input
                    {...describe("budget", true)}
                    aria-required="true"
                    inputMode="decimal"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </Field>
              ) : (
                <Field
                  label={`Amount each period (${currency})`}
                  htmlFor={idOf("budget")}
                  required
                  hint="Renews every period."
                  hintId={hintIdOf("budget")}
                  error={errors.budget}
                  errorId={errorIdOf("budget")}
                >
                  <Input
                    {...describe("budget", true)}
                    aria-required="true"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
              )}

              <Field
                label="What happens to unused hours"
                htmlFor={idOf("rollover")}
                required
                error={errors.rollover}
                errorId={errorIdOf("rollover")}
              >
                <select
                  {...describe("rollover")}
                  aria-required="true"
                  className={SELECT_CLASS}
                  value={rollover}
                  onChange={(e) => setRollover(e.target.value)}
                >
                  <option value="expire">
                    Expire at the end of each period
                  </option>
                  <option value="carry">Carry over</option>
                  <option value="carry_capped">
                    Carry over, up to a limit
                  </option>
                </select>
              </Field>

              {rollover === "carry_capped" && (
                <Field
                  label="Most hours that can carry over"
                  htmlFor={idOf("cap")}
                  required
                  error={errors.cap}
                  errorId={errorIdOf("cap")}
                >
                  <Input
                    {...describe("cap")}
                    aria-required="true"
                    inputMode="decimal"
                    value={cap}
                    onChange={(e) => setCap(e.target.value)}
                  />
                </Field>
              )}
            </>
          )}

          {type === "fixed_fee" && (
            <Field
              label={`Total fee (${currency})`}
              htmlFor={idOf("amount")}
              required
              error={errors.amount}
              errorId={errorIdOf("amount")}
            >
              <Input
                {...describe("amount")}
                aria-required="true"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          )}

          {type === "time_and_materials" && (
            <>
              <Field
                label={`Hourly rate (${currency})`}
                htmlFor={idOf("rate")}
                required
                error={errors.rate}
                errorId={errorIdOf("rate")}
              >
                <Input
                  {...describe("rate")}
                  aria-required="true"
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </Field>
              <Field
                label={`Not-to-exceed cap (${currency}, optional)`}
                htmlFor={idOf("amount")}
                hint="A warning threshold, not a hard stop: you are warned as billing approaches it, and work can continue."
                hintId={hintIdOf("amount")}
                error={errors.amount}
                errorId={errorIdOf("amount")}
              >
                <Input
                  {...describe("amount", true)}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field>
            </>
          )}

          {type !== "time_and_materials" && (
            <Field
              label={`Hourly rate (${currency}, optional)`}
              htmlFor={idOf("rate")}
              hint="Used to price time that is not covered by the budget."
              hintId={hintIdOf("rate")}
              error={errors.rate}
              errorId={errorIdOf("rate")}
            >
              <Input
                {...describe("rate", true)}
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </Field>
          )}

          <Field
            label="Status"
            htmlFor={idOf("status")}
            error={errors.status}
            errorId={errorIdOf("status")}
          >
            <select
              {...describe("status")}
              className={SELECT_CLASS}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="closed">Closed</option>
            </select>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Starts on"
              htmlFor={idOf("startsOn")}
              error={errors.startsOn}
              errorId={errorIdOf("startsOn")}
            >
              <Input
                {...describe("startsOn")}
                type="date"
                value={startsOn}
                onChange={(e) => setStartsOn(e.target.value)}
              />
            </Field>
            <Field
              label="Ends on"
              htmlFor={idOf("endsOn")}
              hint={
                type === "retainer"
                  ? "Leave empty for an open-ended retainer."
                  : "Optional."
              }
              hintId={hintIdOf("endsOn")}
              error={errors.endsOn}
              errorId={errorIdOf("endsOn")}
            >
              <Input
                {...describe("endsOn", true)}
                type="date"
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
              />
            </Field>
          </div>

          <Field
            label="Round each invoice line up to the nearest"
            htmlFor={idOf("rounding")}
            error={errors.rounding}
            errorId={errorIdOf("rounding")}
          >
            <select
              {...describe("rounding")}
              className={SELECT_CLASS}
              value={rounding}
              onChange={(e) => setRounding(e.target.value)}
            >
              {ROUNDING_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Notes"
            htmlFor={idOf("notes")}
            error={errors.notes}
            errorId={errorIdOf("notes")}
          >
            <Textarea
              {...describe("notes")}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={pending}>
              {isEdit ? "Save changes" : "Create engagement"}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

export default EngagementForm;
