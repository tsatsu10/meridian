import { describe, expect, it } from "vitest";
import { localMidnight, periodBounds, workspaceDay } from "../workspace-day";

describe("workspaceDay", () => {
  it("puts a late-evening instant on the local day, not the UTC one", () => {
    // 00:30 UTC on the 2nd is still the 1st in New York. Without
    // this, an evening's work lands on tomorrow and a month
    // boundary moves an entry into the wrong invoice.
    expect(
      workspaceDay(new Date("2026-03-02T00:30:00Z"), "America/New_York"),
    ).toBe("2026-03-01");
    expect(workspaceDay(new Date("2026-03-02T00:30:00Z"), "UTC")).toBe(
      "2026-03-02",
    );
  });

  it("puts an early-morning instant on the local day east of UTC", () => {
    expect(
      workspaceDay(new Date("2026-03-01T23:30:00Z"), "Australia/Sydney"),
    ).toBe("2026-03-02");
  });

  it("handles a DST transition without losing or duplicating a day", () => {
    // 2026-03-08 is the US spring-forward. The month must still
    // have 31 distinct days.
    const days = new Set<string>();
    for (let d = 0; d < 31; d++) {
      days.add(
        workspaceDay(
          new Date(Date.UTC(2026, 2, d + 1, 12)),
          "America/New_York",
        ),
      );
    }
    expect(days.size).toBe(31);
  });

  it("accepts legacy IANA names", () => {
    expect(
      workspaceDay(new Date("2026-03-01T20:00:00Z"), "Asia/Calcutta"),
    ).toBe("2026-03-02");
  });

  it("throws on an invalid timezone", () => {
    expect(() => workspaceDay(new Date(), "Not/AZone")).toThrow(RangeError);
  });
});

describe("periodBounds", () => {
  it("bounds a month in the workspace zone", () => {
    const { from, to } = periodBounds("2026-03", "America/New_York");
    expect(from.toISOString()).toBe("2026-03-01T05:00:00.000Z");
    expect(to.toISOString()).toBe("2026-04-01T04:00:00.000Z");
  });

  it("rolls December into January of the next year", () => {
    const { from, to } = periodBounds("2026-12", "UTC");
    expect(from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("rejects a malformed month", () => {
    for (const bad of [
      "2026-13",
      "2026-00",
      "2026-3",
      "202603",
      "2026-03-01",
      "",
    ]) {
      expect(() => periodBounds(bad, "UTC")).toThrow();
    }
  });
});

describe("localMidnight", () => {
  it("returns the instant of local midnight on a day, across DST", () => {
    expect(localMidnight("2026-03-08", "America/New_York").toISOString()).toBe(
      "2026-03-08T05:00:00.000Z",
    );
    // After spring-forward the offset is -4.
    expect(localMidnight("2026-03-09", "America/New_York").toISOString()).toBe(
      "2026-03-09T04:00:00.000Z",
    );
  });

  it.each([
    ["America/Havana", "2026-03-08"], // spring-forward at 00:00: midnight does not exist
    ["America/Santiago", "2026-09-06"], // same, southern hemisphere
    ["America/Havana", "2026-11-01"], // fall-back: midnight repeats, earlier one wins
  ])("returns the first instant of the day in %s on %s", (tz, day) => {
    const t = localMidnight(day, tz);
    expect(workspaceDay(t, tz)).toBe(day);
    expect(workspaceDay(new Date(t.getTime() - 1), tz)).not.toBe(day);
  });
});
