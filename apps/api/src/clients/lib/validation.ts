import { z } from "zod";
import { ValidationError } from "../../utils/errors";

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/**
 * ISO-4217. The shape check alone is not enough: the web renders amounts
 * with Intl.NumberFormat, which throws RangeError on an unknown code.
 */
export const currencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as GBP.")
  .refine((code) => CURRENCIES.has(code), "That is not a known currency code.");

/** Shown under the field, so it is a sentence a person can act on. */
const EMAIL_MESSAGE = "Enter an email address such as accounts@example.com.";

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => (v ? v : null));

export const clientFields = {
  name: z
    .string()
    .trim()
    .min(1, "Give the client a name.")
    .max(200, "Keep the name to 200 characters or fewer."),
  legalName: optionalText,
  billingEmail: z
    .string()
    .trim()
    .email(EMAIL_MESSAGE)
    .max(320, EMAIL_MESSAGE)
    .nullish()
    .transform((v) => v ?? null),
  billingAddress: optionalText,
  taxReference: optionalText,
  notes: optionalText,
};

export const createClientSchema = z.object({
  workspaceId: z.string().min(1),
  currency: currencySchema,
  ...clientFields,
});

export const updateClientSchema = z
  .object({ currency: currencySchema, ...clientFields })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");

export const idParamSchema = z.object({ id: z.string().min(1) });

export const listQuerySchema = z.object({
  workspaceId: z.string().min(1),
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

/**
 * zValidator hook: failures use the API's error envelope
 * ({ error: { message, code, errors, ... } }) instead of the raw zod result.
 * Every issue tied to a field becomes `{ field, message }` in `errors`, the
 * same contract as the engagement validator, so forms can show it under the
 * field. The sentence is the first issue's message.
 */
export function rejectInvalid(
  result: { success: boolean; error?: z.ZodError },
  _c: unknown,
): void {
  if (!result.success) {
    const issues = result.error?.issues ?? [];
    const errors = issues
      .filter((issue) => issue.path.length > 0)
      .map((issue) => ({
        field: String(issue.path[0]),
        message: issue.message,
      }));
    throw new ValidationError(
      issues[0]?.message ?? "Invalid input.",
      undefined,
      errors,
    );
  }
}

const contactFields = {
  name: z
    .string()
    .trim()
    .min(1, "Give the contact a name.")
    .max(200, "Keep the name to 200 characters or fewer."),
  email: z.string().trim().email(EMAIL_MESSAGE).max(320, EMAIL_MESSAGE),
  roleTitle: optionalText,
  phone: optionalText,
  isPrimary: z.boolean(),
};

// userId is deliberately not accepted: it is filled by Project 9, never by a
// caller. Unknown keys are stripped by z.object.
export const addContactSchema = z.object({
  ...contactFields,
  isPrimary: contactFields.isPrimary.optional().default(false),
});

export const updateContactSchema = z
  .object(contactFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update.");

export const contactParamSchema = z.object({
  id: z.string().min(1),
  contactId: z.string().min(1),
});

export type AddContactInput = z.infer<typeof addContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
