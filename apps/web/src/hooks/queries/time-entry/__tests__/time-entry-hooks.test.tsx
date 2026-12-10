import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useConfirmEntry from "../../../mutations/time-entry/use-confirm-entry";
import useLogTime from "../../../mutations/time-entry/use-log-time";
import useStartTimer from "../../../mutations/time-entry/use-start-timer";
import useStopTimer from "../../../mutations/time-entry/use-stop-timer";
import useRunningTimer from "../use-running-timer";
import useTimeEntries from "../use-time-entries";
import useUnbilledValue from "../use-unbilled-value";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function ok(body: unknown, status = 200) {
  return { ok: true, status, json: async () => body };
}

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { wrapper, queryClient };
}

beforeEach(() => {
  mockFetch.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useRunningTimer", () => {
  it("passes credentials", async () => {
    mockFetch.mockResolvedValue(ok(null));
    const { wrapper } = makeWrapper();
    renderHook(() => useRunningTimer(), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(String(mockFetch.mock.calls[0][0])).toMatch(
      /\/time-entry\/running$/,
    );
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
  });

  it("polls the running timer so a second tab stays honest", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockFetch.mockResolvedValue(ok(null));
    const { wrapper } = makeWrapper();
    renderHook(() => useRunningTimer(), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("surfaces a 403 as an error, never an empty value", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRunningTimer(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("useTimeEntries", () => {
  it("puts from and to in the URL and surfaces a 403 as an error", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () =>
        useTimeEntries("2026-08-01T00:00:00.000Z", "2026-08-08T00:00:00.000Z"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toContain("from=2026-08-01T00%3A00%3A00.000Z");
    expect(url).toContain("to=2026-08-08T00%3A00%3A00.000Z");
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
    expect(result.current.data).toBeUndefined();
  });
});

describe("useUnbilledValue", () => {
  it("sends workspaceId and groupBy; disabled without a workspace", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper } = makeWrapper();
    renderHook(() => useUnbilledValue(undefined, "client"), { wrapper });
    expect(mockFetch).not.toHaveBeenCalled();
    renderHook(() => useUnbilledValue("ws-1", "person"), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toContain("/time-entry/unbilled");
    expect(url).toContain("workspaceId=ws-1");
    expect(url).toContain("groupBy=person");
  });
});

describe("mutations", () => {
  it("starting a timer posts and invalidates running, entries and unbilled", async () => {
    mockFetch.mockResolvedValue(ok({ id: "t1" }, 201));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useStartTimer(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ projectId: "p1", description: "x" });
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/time-entry\/start$/);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(init.body)).toEqual({
      projectId: "p1",
      description: "x",
    });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["time-entry", "running"]);
    expect(keys).toContainEqual(["time-entry", "entries"]);
    expect(keys).toContainEqual(["time-entry", "unbilled"]);
  });

  it("stopping with nothing running (404) is not an error and refetches running", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { message: "No timer is running." } }),
    });
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useStopTimer(), { wrapper });
    let value: unknown;
    await act(async () => {
      value = await result.current.mutateAsync();
    });
    expect(value).toBeNull();
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      "time-entry",
      "running",
    ]);
  });

  it("stopping surfaces other failures", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: "boom" } }),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useStopTimer(), { wrapper });
    await expect(result.current.mutateAsync()).rejects.toMatchObject({
      status: 500,
    });
  });

  it("logging time posts the body and rejects with field errors", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          message: "Bad",
          code: "VAL_001",
          errors: [{ field: "durationSeconds", message: "Too long." }],
        },
      }),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useLogTime(), { wrapper });
    await expect(
      result.current.mutateAsync({
        projectId: "p1",
        durationSeconds: 999999,
        on: "2026-08-01",
      }),
    ).rejects.toMatchObject({
      status: 400,
      fieldErrors: [{ field: "durationSeconds", message: "Too long." }],
    });
    expect(String(mockFetch.mock.calls[0][0])).toMatch(/\/time-entry\/log$/);
  });

  it("confirming posts to /:id/confirm and invalidates entries", async () => {
    mockFetch.mockResolvedValue(ok({ id: "e/1" }));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useConfirmEntry(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ entryId: "e/1" });
    });
    expect(String(mockFetch.mock.calls[0][0])).toMatch(
      /\/time-entry\/e%2F1\/confirm$/,
    );
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      "time-entry",
      "entries",
    ]);
  });

  it("mutations are not retried under the app's mutations.retry default", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: "boom" } }),
    });
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 1, retryDelay: 0 } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const start = renderHook(() => useStartTimer(), { wrapper });
    const log = renderHook(() => useLogTime(), { wrapper });
    const confirm = renderHook(() => useConfirmEntry(), { wrapper });
    const stop = renderHook(() => useStopTimer(), { wrapper });
    const cases: [string, () => Promise<unknown>][] = [
      ["start", () => start.result.current.mutateAsync({ projectId: "p" })],
      [
        "log",
        () =>
          log.result.current.mutateAsync({
            projectId: "p",
            durationSeconds: 60,
            on: "2026-08-01",
          }),
      ],
      ["confirm", () => confirm.result.current.mutateAsync({ entryId: "e" })],
      ["stop", () => stop.result.current.mutateAsync()],
    ];
    for (const [label, run] of cases) {
      mockFetch.mockClear();
      await act(async () => {
        await run().catch(() => undefined);
      });
      expect(mockFetch, label).toHaveBeenCalledTimes(1);
    }
  });
});
