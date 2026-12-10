import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTimeEntryContext } from "../time-entry";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => mockFetch.mockReset());

describe("getTimeEntryContext", () => {
  it("reads the time-entry context for the workspace, with cookies", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ timezone: "Africa/Accra", plausibleDaySeconds: 1 }),
    });
    const ctx = await getTimeEntryContext("ws 1");
    expect(ctx.timezone).toBe("Africa/Accra");
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/time-entry\/context\?workspaceId=ws\+1$/);
    expect(init.credentials).toBe("include");
  });
});
