import { describe, expect, it } from "vitest";
import { ValidationError } from "../../utils/errors";
import {
  addContactSchema,
  createClientSchema,
  rejectInvalid,
} from "../lib/validation";

function rejection(result: ReturnType<typeof createClientSchema.safeParse>) {
  try {
    rejectInvalid(result, undefined);
  } catch (err) {
    return err as ValidationError;
  }
  throw new Error("expected rejectInvalid to throw");
}

describe("rejectInvalid", () => {
  it("reports every zod issue as a field error with a human message", () => {
    const err = rejection(
      createClientSchema.safeParse({
        workspaceId: "ws",
        currency: "GBP",
        name: "  ",
        billingEmail: "not-an-email",
      }),
    );
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.status).toBe(400);
    expect(err.errors).toEqual([
      { field: "name", message: "Give the client a name." },
      {
        field: "billingEmail",
        message: "Enter an email address such as accounts@example.com.",
      },
    ]);
    // The sentence is the first field's message, not "name: ..." zod text.
    expect(err.message).toBe("Give the client a name.");
  });

  it("gives a contact's email a human message too", () => {
    const err = rejection(
      addContactSchema.safeParse({ name: "Ada", email: "nope" }) as ReturnType<
        typeof createClientSchema.safeParse
      >,
    );
    expect(err.errors).toEqual([
      {
        field: "email",
        message: "Enter an email address such as accounts@example.com.",
      },
    ]);
  });

  it("leaves whole-object issues out of the field list but keeps the sentence", () => {
    const err = rejection({
      success: false,
      error: createClientSchema
        .refine(() => false, "Nothing to update.")
        .safeParse({ workspaceId: "ws", currency: "GBP", name: "A" }).error,
    } as ReturnType<typeof createClientSchema.safeParse>);
    expect(err.message).toBe("Nothing to update.");
    expect(err.errors).toEqual([]);
  });

  it("does nothing on success", () => {
    expect(() =>
      rejectInvalid(
        createClientSchema.safeParse({
          workspaceId: "ws",
          currency: "GBP",
          name: "Acme",
        }),
        undefined,
      ),
    ).not.toThrow();
  });
});
