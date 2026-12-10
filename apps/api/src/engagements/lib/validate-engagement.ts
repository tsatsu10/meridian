import { ValidationError } from "../../utils/errors";

export const ENGAGEMENT_TYPES = [
  "retainer",
  "fixed_fee",
  "time_and_materials",
] as const;
export type EngagementType = (typeof ENGAGEMENT_TYPES)[number];

export const ENGAGEMENT_STATUSES = [
  "draft",
  "active",
  "paused",
  "closed",
] as const;

/** Postgres integer upper bound; money and seconds are stored as integers. */
const MAX_INT = 2147483647;

/**
 * The terms the validator looks at. Everything but `type` may be absent;
 * absent and the column default (period "none", rollover "expire", null
 * numbers) are treated the same, so a stored row can be validated as-is.
 */
export type EngagementTermsInput = {
  type: string;
  /** Calendar dates, YYYY-MM-DD; they order correctly as strings. */
  startsOn?: string | null;
  endsOn?: string | null;
  defaultBillRate?: number | null;
  budgetAmount?: number | null;
  budgetSeconds?: number | null;
  period?: string | null;
  rollover?: string | null;
  rolloverCapSeconds?: number | null;
  roundingIncrementMinutes?: number | null;
};

export type EngagementFieldError = { field: string; message: string };

export type EngagementValidation =
  | { ok: true }
  | { ok: false; errors: EngagementFieldError[] };

const present = <T>(v: T | null | undefined): v is T =>
  v !== null && v !== undefined;

/**
 * Validates an engagement's type-specific terms and returns EVERY problem, each
 * tagged with the field the UI should attach it to ("budget" stands for
 * "budgetSeconds or budgetAmount").
 *
 * Fields that do not belong to the type are rejected as well as required ones
 * enforced: a period on a fixed fee is a bug, not a harmless extra.
 */
export function validateEngagement(
  input: EngagementTermsInput,
): EngagementValidation {
  const errors: EngagementFieldError[] = [];
  const fail = (field: string, message: string) =>
    errors.push({ field, message });

  if (!(ENGAGEMENT_TYPES as readonly string[]).includes(input.type)) {
    return {
      ok: false,
      errors: [
        {
          field: "type",
          message: "Choose retainer, fixed fee, or time and materials.",
        },
      ],
    };
  }
  const type = input.type as EngagementType;

  const nonNegativeInt = (field: string, value: number | null | undefined) => {
    if (!present(value)) return;
    if (!Number.isInteger(value) || value < 0 || value > MAX_INT) {
      fail(field, "Use a whole number of zero or more.");
    }
  };
  nonNegativeInt("defaultBillRate", input.defaultBillRate);
  nonNegativeInt("budgetAmount", input.budgetAmount);
  nonNegativeInt("budgetSeconds", input.budgetSeconds);
  nonNegativeInt("rolloverCapSeconds", input.rolloverCapSeconds);
  nonNegativeInt("roundingIncrementMinutes", input.roundingIncrementMinutes);

  if (input.startsOn && input.endsOn && input.endsOn < input.startsOn) {
    fail("endsOn", "The end date cannot be before the start date.");
  }

  const period = input.period ?? "none";
  const rollover = input.rollover ?? "expire";

  if (type === "retainer") {
    if (period !== "monthly" && period !== "quarterly") {
      fail("period", "A retainer renews monthly or quarterly.");
    }
    if (!present(input.budgetSeconds) && !present(input.budgetAmount)) {
      fail("budget", "Give the retainer an hours or an amount budget.");
    }
    if (!["expire", "carry", "carry_capped"].includes(rollover)) {
      fail("rollover", "Choose expire, carry, or carry up to a cap.");
    } else if (
      rollover === "carry_capped" &&
      !present(input.rolloverCapSeconds)
    ) {
      fail("rolloverCapSeconds", "Set the most hours that may carry over.");
    } else if (
      rollover !== "carry_capped" &&
      present(input.rolloverCapSeconds)
    ) {
      fail(
        "rolloverCapSeconds",
        "A carry-over cap only applies when rollover is capped.",
      );
    }
    return errors.length ? { ok: false, errors } : { ok: true };
  }

  const label = type === "fixed_fee" ? "a fixed fee" : "time and materials";
  if (period !== "none") fail("period", `${label} has no renewal period.`);
  if (rollover !== "expire") {
    fail("rollover", `${label} has no rollover policy.`);
  }
  if (present(input.budgetSeconds)) {
    fail("budgetSeconds", `${label} has no hours budget.`);
  }
  if (present(input.rolloverCapSeconds)) {
    fail("rolloverCapSeconds", `${label} has no rollover cap.`);
  }

  if (type === "fixed_fee" && !present(input.budgetAmount)) {
    fail("budgetAmount", "Give the fixed fee its amount.");
  }
  if (type === "time_and_materials" && !present(input.defaultBillRate)) {
    fail("defaultBillRate", "Set the hourly rate.");
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Throws the standard 400 (VAL_001) carrying every field error as `error.errors`. */
export function assertValidEngagement(input: EngagementTermsInput): void {
  const result = validateEngagement(input);
  if (!result.ok) {
    throw new ValidationError(
      result.errors[0]?.message ?? "Validation failed",
      undefined,
      result.errors,
    );
  }
}
