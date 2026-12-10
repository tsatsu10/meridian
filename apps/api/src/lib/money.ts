/**
 * Money is stored and moved as integer minor units. Never as a float, and
 * never as a float even briefly: `parseFloat("0.29") * 100` is
 * 28.999999999999996, so multiplying a parsed decimal loses a cent on values
 * a user typed themselves.
 *
 * How many minor-unit digits a currency has is a property of the currency
 * (JPY 0, GBP 2, KWD 3), so it is read from Intl, never assumed to be 2. This
 * mirrors apps/web/src/lib/money.ts.
 *
 * Time is stored as seconds (see the program spec, D14).
 */
export type MinorUnits = number;

/** Minor-unit digits for an ISO-4217 code. Throws RangeError on an unknown one. */
export function minorUnitExponent(currency: string): number {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

const AMOUNT = /^(-?)(\d+)(?:\.(\d+))?$/;

/** Parse a decimal string in `currency` into integer minor units, exactly. */
export function toMinorUnits(major: string, currency: string): MinorUnits {
  const exponent = minorUnitExponent(currency);
  const trimmed = major.trim();
  const match = AMOUNT.exec(trimmed);
  if (!match) throw new Error(`Not a valid amount: "${major}"`);

  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > exponent) {
    throw new Error(
      exponent === 0
        ? `Amounts in ${currency} have no decimal places.`
        : `Amounts in ${currency} cannot have more than ${exponent} decimal places.`,
    );
  }
  const minor = BigInt(whole + fraction.padEnd(exponent, "0"));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Amount is too large: "${major}"`);
  }
  const value = Number(minor);
  return sign === "-" && value !== 0 ? -value : value;
}

/** Display integer minor units in `currency`, with that currency's own exponent. */
export function formatMinorUnits(
  m: MinorUnits,
  currency: string,
  locale?: string,
): string {
  const exponent = minorUnitExponent(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  }).format(m / 10 ** exponent);
}

/**
 * Rounds a duration up to the next whole increment. `incrementMinutes`
 * of 0 means no rounding. Zero stays zero: an empty invoice line must
 * not become fifteen minutes.
 */
export function roundUpSeconds(
  seconds: number,
  incrementMinutes: number,
): number {
  if (incrementMinutes <= 0 || seconds <= 0) return seconds;
  const step = incrementMinutes * 60;
  return Math.ceil(seconds / step) * step;
}

export function secondsToBillableHours(seconds: number): number {
  return Math.round((seconds / 3600) * 100) / 100;
}
