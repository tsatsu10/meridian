import { describe, expect, it } from "vitest";
import { formatMoney, parseMoneyInput } from "../money";

describe("formatMoney", () => {
  it("formats minor units in the client's currency", () => {
    expect(formatMoney(125000, "GBP", "en-GB")).toMatch(/1,250\.00/);
    expect(formatMoney(0, "USD", "en-US")).toMatch(/0\.00/);
  });

  it("never renders a float artefact", () => {
    expect(formatMoney(829, "USD", "en-US")).toBe("$8.29");
    expect(formatMoney(2147483647, "USD", "en-US")).toBe("$21,474,836.47");
  });

  it("uses the currency's own exponent", () => {
    expect(formatMoney(1250, "JPY", "en-US")).toMatch(/1,250$/);
    expect(formatMoney(1250, "JPY", "en-US")).not.toMatch(/\./);
    expect(formatMoney(1234, "KWD", "en-US")).toMatch(/1\.234/);
    expect(formatMoney(2147483647, "JPY", "en-US")).toMatch(/2,147,483,647/);
    expect(formatMoney(2147483647, "KWD", "en-US")).toMatch(/2,147,483\.647/);
  });

  it("formats negative amounts", () => {
    expect(formatMoney(-829, "USD", "en-US")).toMatch(/8\.29/);
    expect(formatMoney(-829, "USD", "en-US")).toMatch(/-/);
  });
});

describe("parseMoneyInput", () => {
  it("parses user input to minor units", () => {
    expect(parseMoneyInput("1,250.00", "GBP")).toBe(125000);
    expect(parseMoneyInput("99", "GBP")).toBe(9900);
    expect(parseMoneyInput("8.29", "USD")).toBe(829);
    expect(parseMoneyInput("8.5", "USD")).toBe(850);
    expect(parseMoneyInput("0", "USD")).toBe(0);
  });

  it("respects the currency exponent", () => {
    expect(parseMoneyInput("99", "JPY")).toBe(99);
    expect(parseMoneyInput("99.5", "JPY")).toBeNull();
    expect(parseMoneyInput("1.234", "KWD")).toBe(1234);
    expect(parseMoneyInput("1", "KWD")).toBe(1000);
    expect(parseMoneyInput("1.234", "GBP")).toBeNull();
  });

  it("trims whitespace and accepts only valid grouping", () => {
    expect(parseMoneyInput("  12.50 ", "USD")).toBe(1250);
    expect(parseMoneyInput("1,250", "USD")).toBe(125000);
    expect(parseMoneyInput("1,25,0", "USD")).toBeNull();
    expect(parseMoneyInput(",250", "USD")).toBeNull();
  });

  it("is exact for large values", () => {
    expect(parseMoneyInput("21,474,836.47", "USD")).toBe(2147483647);
  });

  it("returns null rather than guessing on bad input", () => {
    for (const bad of [
      "",
      "   ",
      "abc",
      "1.234",
      "--5",
      "-5",
      "£5",
      "5 USD",
      "1e3",
      "1.",
      ".5",
      "1.2.3",
    ]) {
      expect(parseMoneyInput(bad, "USD")).toBeNull();
    }
  });
});
