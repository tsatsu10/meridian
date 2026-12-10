import { describe, expect, it } from "vitest";
import {
  type EngagementTermsInput,
  validateEngagement,
} from "../validate-engagement";

/** Narrow the union: a failing validation's errors, or throw. */
function errorsOf(input: EngagementTermsInput) {
  const r = validateEngagement(input);
  if (r.ok) throw new Error("expected validation to fail");
  return r.errors;
}

describe("retainer", () => {
  it("requires a period and a budget", () => {
    const errors = errorsOf({ type: "retainer", period: "none" });
    expect(errors.map((e) => e.field).sort()).toEqual(["budget", "period"]);
  });

  it("accepts a monthly retainer with an hours budget", () => {
    expect(
      validateEngagement({
        type: "retainer",
        period: "monthly",
        budgetSeconds: 144000,
        rollover: "expire",
      }).ok,
    ).toBe(true);
  });

  it("accepts a quarterly retainer with a money budget", () => {
    expect(
      validateEngagement({
        type: "retainer",
        period: "quarterly",
        budgetAmount: 500000,
      }).ok,
    ).toBe(true);
  });

  it("requires a cap when rollover is carry_capped", () => {
    const errors = errorsOf({
      type: "retainer",
      period: "monthly",
      budgetSeconds: 144000,
      rollover: "carry_capped",
    });
    expect(errors[0]?.field).toBe("rolloverCapSeconds");
  });

  it("rejects a cap when rollover is not carry_capped", () => {
    const errors = errorsOf({
      type: "retainer",
      period: "monthly",
      budgetSeconds: 144000,
      rollover: "carry",
      rolloverCapSeconds: 3600,
    });
    expect(errors.map((e) => e.field)).toEqual(["rolloverCapSeconds"]);
  });
});

describe("fixed_fee", () => {
  it("requires an amount", () => {
    expect(validateEngagement({ type: "fixed_fee" }).ok).toBe(false);
  });

  it("rejects a period", () => {
    // A fixed fee has no periods, so a form offering one is a bug.
    const errors = errorsOf({
      type: "fixed_fee",
      budgetAmount: 500000,
      period: "monthly",
    });
    expect(errors[0]?.field).toBe("period");
  });

  it("accepts the default period and rollover", () => {
    expect(
      validateEngagement({
        type: "fixed_fee",
        budgetAmount: 500000,
        period: "none",
        rollover: "expire",
      }).ok,
    ).toBe(true);
  });

  it("rejects a rollover policy", () => {
    const errors = errorsOf({
      type: "fixed_fee",
      budgetAmount: 500000,
      rollover: "carry",
    });
    expect(errors.map((e) => e.field)).toEqual(["rollover"]);
  });

  it("rejects an hours budget and a rollover cap", () => {
    const errors = errorsOf({
      type: "fixed_fee",
      budgetAmount: 500000,
      budgetSeconds: 3600,
      rolloverCapSeconds: 3600,
    });
    expect(errors.map((e) => e.field).sort()).toEqual([
      "budgetSeconds",
      "rolloverCapSeconds",
    ]);
  });
});

describe("time_and_materials", () => {
  it("requires a rate", () => {
    expect(validateEngagement({ type: "time_and_materials" }).ok).toBe(false);
  });

  it("treats budgetAmount as an optional not-to-exceed cap", () => {
    expect(
      validateEngagement({
        type: "time_and_materials",
        defaultBillRate: 12500,
      }).ok,
    ).toBe(true);
    expect(
      validateEngagement({
        type: "time_and_materials",
        defaultBillRate: 12500,
        budgetAmount: 1000000,
      }).ok,
    ).toBe(true);
  });

  it("rejects retainer-only fields", () => {
    const errors = errorsOf({
      type: "time_and_materials",
      defaultBillRate: 12500,
      period: "monthly",
      budgetSeconds: 3600,
    });
    expect(errors.map((e) => e.field).sort()).toEqual([
      "budgetSeconds",
      "period",
    ]);
  });
});

describe("all types", () => {
  it("rejects an unknown type", () => {
    expect(errorsOf({ type: "handshake" })[0]?.field).toBe("type");
  });

  it("rejects a negative rate or budget", () => {
    for (const bad of [
      { type: "time_and_materials", defaultBillRate: -1 },
      { type: "fixed_fee", budgetAmount: -1 },
    ]) {
      expect(validateEngagement(bad).ok).toBe(false);
    }
  });

  it("rejects fractional or oversized money and seconds", () => {
    for (const bad of [
      { type: "time_and_materials", defaultBillRate: 10.5 },
      { type: "fixed_fee", budgetAmount: 2147483648 },
    ]) {
      expect(validateEngagement(bad).ok).toBe(false);
    }
  });

  it("rejects ends_on before starts_on", () => {
    const errors = errorsOf({
      type: "time_and_materials",
      defaultBillRate: 100,
      startsOn: new Date("2026-06-01"),
      endsOn: new Date("2026-01-01"),
    });
    expect(errors[0]?.field).toBe("endsOn");
  });

  it("rejects a rounding increment that is not a whole non-negative minute count", () => {
    for (const bad of [-5, 1.5]) {
      expect(
        validateEngagement({
          type: "time_and_materials",
          defaultBillRate: 100,
          roundingIncrementMinutes: bad,
        }).ok,
      ).toBe(false);
    }
    expect(
      validateEngagement({
        type: "time_and_materials",
        defaultBillRate: 100,
        roundingIncrementMinutes: 0,
      }).ok,
    ).toBe(true);
  });

  it("reports every problem at once, not the first", () => {
    const errors = errorsOf({
      type: "retainer",
      period: "none",
      defaultBillRate: -1,
      roundingIncrementMinutes: -1,
    });
    expect(errors.map((e) => e.field).sort()).toEqual([
      "budget",
      "defaultBillRate",
      "period",
      "roundingIncrementMinutes",
    ]);
  });
});
