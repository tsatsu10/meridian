import { describe, expect, it } from "vitest";
import { roundUpSeconds, secondsToBillableHours, toMinorUnits } from "../money";

describe("toMinorUnits", () => {
  it("parses a decimal string exactly", () => {
    expect(toMinorUnits("19.99")).toBe(1999);
    expect(toMinorUnits("100")).toBe(10000);
    expect(toMinorUnits("0.01")).toBe(1);
  });

  it("does not lose a cent to float arithmetic", () => {
    // parseFloat("0.29") * 100 === 28.999999999999996, which
    // truncates to 28. Parsing the string rather than
    // multiplying is the whole point of this module.
    expect(toMinorUnits("0.29")).toBe(29);
    expect(toMinorUnits("8.29")).toBe(829);
    expect(toMinorUnits("1.10")).toBe(110);
  });

  it("rejects more than two decimal places", () => {
    expect(() => toMinorUnits("1.234")).toThrow(/two decimal/i);
  });

  it("rejects a non-numeric string", () => {
    expect(() => toMinorUnits("ten")).toThrow();
    expect(() => toMinorUnits("")).toThrow();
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
