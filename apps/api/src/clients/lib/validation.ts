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

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => (v ? v : null));

export const clientFields = {
  name: z.string().trim().min(1, "Give the client a name.").max(200),
  legalName: optionalText,
  billingEmail: z
    .string()
    .trim()
    .email()
    .max(320)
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
 * ({ error: { message, code, ... } }) instead of the raw zod result.
 */
export function rejectInvalid(
  result: { success: boolean; error?: z.ZodError },
  _c: unknown,
): void {
  if (!result.success) {
    const first = result.error?.issues[0];
    const where = first?.path.join(".");
    throw new ValidationError(
      first ? `${where ? `${where}: ` : ""}${first.message}` : "Invalid input.",
    );
  }
}

const contactFields = {
  name: z.string().trim().min(1, "Give the contact a name.").max(200),
  email: z.string().trim().email().max(320),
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
