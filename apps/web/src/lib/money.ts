/**
 * Money is integer minor units plus an ISO-4217 currency. The number of
 * minor-unit digits is a property of the currency (JPY 0, GBP 2, KWD 3), so it
 * is read from Intl rather than assumed.
 */

function minorUnitExponent(currency: string): number {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

export function formatMoney(
  minorUnits: number,
  currency: string,
  locale?: string,
): string {
  const exponent = minorUnitExponent(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(minorUnits / 10 ** exponent);
}

// Digits with optional well-formed thousands grouping, optional fraction.
const AMOUNT = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/;

/** Parse user-typed money into minor units, or null. Never guesses. */
export function parseMoneyInput(text: string, currency: string): number | null {
  let exponent: number;
  try {
    exponent = minorUnitExponent(currency);
  } catch {
    return null;
  }
  const match = AMOUNT.exec(text.trim());
  if (!match) return null;
  const whole = match[1].replace(/,/g, "");
  const fraction = match[2] ?? "";
  if (fraction.length > exponent) return null;
  const minor = BigInt(whole + fraction.padEnd(exponent, "0"));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(minor);
}
