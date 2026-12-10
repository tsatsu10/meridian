import { describe, expect, it } from "vitest";
import {
  formatMinorUnits,
  roundUpSeconds,
  secondsToBillableHours,
  toMinorUnits,
} from "../money";

describe("toMinorUnits", () => {
  it("parses a decimal string exactly", () => {
    expect(toMinorUnits("19.99", "USD")).toBe(1999);
    expect(toMinorUnits("100", "USD")).toBe(10000);
    expect(toMinorUnits("0.01", "GBP")).toBe(1);
    expect(toMinorUnits("-2.5", "EUR")).toBe(-250);
  });

  it("does not lose a cent to float arithmetic", () => {
    // parseFloat("0.29") * 100 === 28.999999999999996, which
    // truncates to 28. Parsing the string rather than
    // multiplying is the whole point of this module.
    expect(toMinorUnits("0.29", "USD")).toBe(29);
    expect(toMinorUnits("8.29", "USD")).toBe(829);
    expect(toMinorUnits("1.10", "USD")).toBe(110);
  });

  it("takes the exponent from the currency: JPY has no minor unit", () => {
    expect(toMinorUnits("5000", "JPY")).toBe(5000);
    expect(() => toMinorUnits("5000.5", "JPY")).toThrow(/no decimal places/i);
  });

  it("takes the exponent from the currency: KWD has three", () => {
    expect(toMinorUnits("1.234", "KWD")).toBe(1234);
    expect(toMinorUnits("1.2", "KWD")).toBe(1200);
    expect(toMinorUnits("7", "KWD")).toBe(7000);
    expect(() => toMinorUnits("1.2345", "KWD")).toThrow(
      /more than 3 decimal places/i,
    );
  });

  it("rejects more decimal places than the currency has", () => {
    expect(() => toMinorUnits("1.234", "USD")).toThrow(
      /more than 2 decimal places/i,
    );
  });

  it("rejects a non-numeric string and an unknown currency", () => {
    expect(() => toMinorUnits("ten", "USD")).toThrow();
    expect(() => toMinorUnits("", "USD")).toThrow();
    expect(() => toMinorUnits("1", "NOPE")).toThrow();
  });

  it("refuses a value beyond the safe integer range rather than rounding it", () => {
    expect(() => toMinorUnits("90071992547409.92", "USD")).toThrow(/large/i);
  });
});

describe("formatMinorUnits", () => {
  it("formats with the currency's own exponent", () => {
    expect(formatMinorUnits(1999, "USD", "en-US")).toBe("$19.99");
    expect(formatMinorUnits(5000, "JPY", "en-US")).toBe("¥5,000");
    expect(formatMinorUnits(1234, "KWD", "en-US")).toMatch(/^KWD\s1\.234$/);
  });
});

describe("roundUpSeconds", () => {
  it("returns the input unchanged when the increment is 0", () => {
    expect(roundUpSeconds(247, 0)).toBe(247);
  });

  it("rounds up to the next increment", () => {
    expect(roundUpSeconds(1, 15)).toBe(900);
    expect(roundUpSeconds(900, 15)).toBe(900);
    expect(roundUpSeconds(901, 15)).toBe(1800);
  });

  it("leaves zero at zero", () => {
    // An empty invoice line must not become 15 minutes.
    expect(roundUpSeconds(0, 15)).toBe(0);
  });
});

describe("secondsToBillableHours", () => {
  it("converts to hours at two decimal places", () => {
    expect(secondsToBillableHours(3600)).toBe(1);
    expect(secondsToBillableHours(5400)).toBe(1.5);
    expect(secondsToBillableHours(900)).toBe(0.25);
  });
});
