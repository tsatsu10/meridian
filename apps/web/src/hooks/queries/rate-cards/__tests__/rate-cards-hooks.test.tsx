import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useCreateRateCard from "../../../mutations/rate-cards/use-create-rate-card";
import useSupersedeRateCard from "../../../mutations/rate-cards/use-supersede-rate-card";
import useRateCards from "../use-rate-cards";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

const ok = (body: unknown, status = 200) => ({
  ok: true,
  status,
  json: async () => body,
});

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: 1 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { wrapper, queryClient };
}

beforeEach(() => mockFetch.mockReset());

describe("rate card hooks", () => {
  it("lists with workspaceId and engagementId, sending credentials", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper } = makeWrapper();
    renderHook(() => useRateCards("ws1", "e1"), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toContain("/rate-cards?");
    expect(url).toContain("workspaceId=ws1");
    expect(url).toContain("engagementId=e1");
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
  });

  it("throws on a non-OK list response", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: "Forbidden" } }),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRateCards("ws1"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("create never retries and invalidates the list", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCreateRateCard(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ workspaceId: "ws1", engagementId: "e1", userId: "u1" })
        .catch(() => undefined);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    mockFetch.mockReset();
    mockFetch.mockResolvedValue(ok({ id: "c1" }, 201));
    const { wrapper: w2, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const second = renderHook(() => useCreateRateCard(), { wrapper: w2 });
    await act(async () => {
      await second.result.current.mutateAsync({
        workspaceId: "ws1",
        billRate: 100,
      });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["rate-cards", "ws1"] });
  });

  it("supersede PATCHes the card id and never retries", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useSupersedeRateCard(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({
          workspaceId: "ws1",
          rateCardId: "c1",
          patch: { billRate: 5 },
        })
        .catch(() => undefined);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toContain("/rate-cards/c1");
    expect(mockFetch.mock.calls[0][1].method).toBe("PATCH");
  });
});
