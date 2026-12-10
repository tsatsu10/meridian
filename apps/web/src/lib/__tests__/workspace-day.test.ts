import { describe, expect, it } from "vitest";
import {
  addDays,
  localMidnight,
  weekBounds,
  weekStart,
  workspaceDay,
} from "../workspace-day";

describe("workspace-day", () => {
  it("computes the day in the given zone, not the runner's", () => {
    const instant = new Date("2026-03-10T02:30:00Z");
    expect(workspaceDay(instant, "America/Los_Angeles")).toBe("2026-03-09");
    expect(workspaceDay(instant, "UTC")).toBe("2026-03-10");
  });

  it("finds local midnight across a DST edge", () => {
    expect(
      localMidnight("2026-03-08", "America/Los_Angeles").toISOString(),
    ).toBe("2026-03-08T08:00:00.000Z");
  });

  it("does calendar arithmetic and Monday weeks", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(weekStart("2026-03-11")).toBe("2026-03-09");
    expect(weekStart("2026-03-15")).toBe("2026-03-09");
    expect(weekBounds("2026-03-09", "UTC")).toEqual({
      from: "2026-03-09T00:00:00.000Z",
      to: "2026-03-16T00:00:00.000Z",
    });
  });
});
