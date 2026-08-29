/**
 * Money is stored and moved as integer minor units (cents). Never as a
 * float, and never as a float even briefly: `parseFloat("0.29") * 100`
 * is 28.999999999999996, so multiplying a parsed decimal loses a cent
 * on values a user typed themselves.
 *
 * Time is stored as seconds (see the program spec, D14).
 */
export type MinorUnits = number;

const AMOUNT = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;
const TOO_PRECISE = /^-?\d+\.\d{3,}$/;

export function toMinorUnits(major: string): MinorUnits {
  const trimmed = major.trim();
  const match = AMOUNT.exec(trimmed);

  if (!match) {
    if (TOO_PRECISE.test(trimmed)) {
      throw new Error("Amounts cannot have more than two decimal places.");
    }
    throw new Error(`Not a valid amount: "${major}"`);
  }

  const [, sign, whole, fraction = ""] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return sign === "-" ? -cents : cents;
}

export function formatMinorUnits(m: MinorUnits, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(m / 100);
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
