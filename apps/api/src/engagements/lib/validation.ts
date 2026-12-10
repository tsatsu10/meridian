import { z } from "zod";
import { ENGAGEMENT_STATUSES } from "./validate-engagement";

/**
 * Shape-only checks. Anything about what a field means for the engagement's
 * type is validateEngagement's job, so its errors arrive per field instead of
 * as one zod issue. Numbers are therefore plain z.number() here.
 */
/**
 * A contract date is a calendar date, not an instant: exactly YYYY-MM-DD and a
 * real day (no 30 February). It is stored and returned as that string, so no
 * time zone can move it.
 */
export function isCalendarDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(`${v}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v
  );
}
const date = z
  .string()
  .refine(isCalendarDate, "Use a date in the form YYYY-MM-DD.");
const optionalInt = z.number().nullish();
const optionalText = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => (v ? v : null));

const termFields = {
  name: z.string().trim().min(1, "Give the engagement a name.").max(200),
  type: z.string(),
  status: z.enum(ENGAGEMENT_STATUSES),
  startsOn: date.nullish(),
  endsOn: date.nullish(),
  defaultBillRate: optionalInt,
  budgetAmount: optionalInt,
  budgetSeconds: optionalInt,
  period: z.string(),
  rollover: z.string(),
  rolloverCapSeconds: optionalInt,
  roundingIncrementMinutes: z.number(),
  notes: optionalText,
};

export const createEngagementSchema = z.object({
  workspaceId: z.string().min(1),
  clientId: z.string().min(1),
  ...termFields,
  status: termFields.status.optional(),
  period: termFields.period.optional(),
  rollover: termFields.rollover.optional(),
  roundingIncrementMinutes: termFields.roundingIncrementMinutes.optional(),
});

// workspaceId and clientId are deliberately absent: z.object strips them, so
// an engagement can never be moved to another client or workspace.
export const updateEngagementSchema = z
  .object(termFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");

export const listEngagementsQuerySchema = z.object({
  workspaceId: z.string().min(1),
  clientId: z.string().min(1).optional(),
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export type CreateEngagementInput = z.infer<typeof createEngagementSchema>;
export type UpdateEngagementInput = z.infer<typeof updateEngagementSchema>;
