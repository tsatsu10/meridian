import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useAddContact from "../../../mutations/clients/use-add-contact";
import useArchiveClient from "../../../mutations/clients/use-archive-client";
import useCreateClient from "../../../mutations/clients/use-create-client";
import useRestoreClient from "../../../mutations/clients/use-restore-client";
import useCreateEngagement from "../../../mutations/engagements/use-create-engagement";
import useRestoreEngagement from "../../../mutations/engagements/use-restore-engagement";
import useGetEngagement from "../use-get-engagement";
import useGetEngagements from "../use-get-engagements";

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

describe("useGetEngagements", () => {
  it("puts clientId and includeArchived in the URL and key", async () => {
    mockFetch.mockResolvedValue(ok([{ id: "e1" }]));
    const { wrapper, queryClient } = makeWrapper();
    renderHook(
      () =>
        useGetEngagements("ws-1", { clientId: "c1", includeArchived: true }),
      { wrapper },
    );
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toContain("workspaceId=ws-1");
    expect(url).toContain("clientId=c1");
    expect(url).toContain("includeArchived=true");
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
    await waitFor(() =>
      expect(
        queryClient.getQueryData([
          "engagements",
          "ws-1",
          { clientId: "c1", includeArchived: true },
        ]),
      ).toEqual([{ id: "e1" }]),
    );
  });

  it("omits clientId when not given", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper } = makeWrapper();
    renderHook(() => useGetEngagements("ws-1"), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(String(mockFetch.mock.calls[0][0])).not.toContain("clientId");
  });

  it("is disabled without a workspace; get is disabled without either id", () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useGetEngagements(undefined), { wrapper });
    renderHook(() => useGetEngagement("ws-1", undefined), { wrapper });
    renderHook(() => useGetEngagement(undefined, "e1"), { wrapper });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("surfaces a 403 as an error", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useGetEngagements("ws-1"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("mutation invalidation", () => {
  it("creating an engagement invalidates engagements and the clients list", async () => {
    mockFetch.mockResolvedValue(ok({ id: "e1" }, 201));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useCreateEngagement(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        workspaceId: "ws-1",
        input: { clientId: "c1", name: "Retainer", type: "fixed_fee" },
      });
    });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["engagements", "ws-1"]);
    expect(keys).toContainEqual(["clients", "ws-1"]);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/engagements$/);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(init.body)).toMatchObject({
      workspaceId: "ws-1",
      clientId: "c1",
    });
  });

  it("creating a client invalidates the clients list", async () => {
    mockFetch.mockResolvedValue(ok({ id: "c1" }, 201));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useCreateClient(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        workspaceId: "ws-1",
        input: { name: "Acme", currency: "GBP" },
      });
    });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      "clients",
      "ws-1",
    ]);
  });

  it("archiving a client invalidates its detail and the list", async () => {
    mockFetch.mockResolvedValue(ok({ id: "c1" }));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useArchiveClient(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ workspaceId: "ws-1", clientId: "c1" });
    });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["clients", "ws-1"]);
    expect(keys).toContainEqual(["clients", "ws-1", "c1"]);
  });

  it("restoring a client posts to /restore and invalidates what archiving does", async () => {
    mockFetch.mockResolvedValue(ok({ id: "c1" }));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useRestoreClient(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        workspaceId: "ws-1",
        clientId: "c/1",
      });
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/clients\/c%2F1\/restore$/);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["clients", "ws-1"]);
    expect(keys).toContainEqual(["clients", "ws-1", "c/1"]);
    expect(keys).toContainEqual(["engagements", "ws-1"]);
  });

  it("restoring an engagement posts to /restore and invalidates engagements and clients", async () => {
    mockFetch.mockResolvedValue(ok({ id: "e1" }));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useRestoreEngagement(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        workspaceId: "ws-1",
        engagementId: "e1",
      });
    });
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/engagements\/e1\/restore$/);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(["engagements", "ws-1"]);
    expect(keys).toContainEqual(["clients", "ws-1"]);
  });

  it("adding a contact invalidates that client's contacts", async () => {
    mockFetch.mockResolvedValue(ok({ id: "k1" }, 201));
    const { wrapper, queryClient } = makeWrapper();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useAddContact(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({
        workspaceId: "ws-1",
        clientId: "c1",
        input: { name: "Pat", email: "pat@example.com" },
      });
    });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      "clients",
      "ws-1",
      "c1",
      "contacts",
    ]);
  });

  it("a failed mutation rejects with the server's field errors", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          message: "Pick a period.",
          code: "VAL_001",
          errors: [{ field: "period", message: "Pick a period." }],
        },
      }),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCreateEngagement(), { wrapper });
    await expect(
      result.current.mutateAsync({
        workspaceId: "ws-1",
        input: { clientId: "c1", name: "R", type: "retainer" },
      }),
    ).rejects.toMatchObject({
      status: 400,
      fieldErrors: [{ field: "period", message: "Pick a period." }],
    });
  });
  it("a failed create is not retried, even under the app's mutations.retry default", async () => {
    // main.tsx sets mutations.retry: 1. A create whose response is lost after
    // commit would be sent twice and leave a duplicate that can only be
    // archived, so the Project 1 hooks opt out.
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
    const engagement = renderHook(() => useCreateEngagement(), { wrapper });
    const client = renderHook(() => useCreateClient(), { wrapper });
    const contact = renderHook(() => useAddContact(), { wrapper });
    const cases: [string, () => Promise<unknown>][] = [
      [
        "engagement",
        () =>
          engagement.result.current.mutateAsync({
            workspaceId: "ws-1",
            input: { clientId: "c1", name: "R", type: "fixed_fee" },
          }),
      ],
      [
        "client",
        () =>
          client.result.current.mutateAsync({
            workspaceId: "ws-1",
            input: { name: "Acme", currency: "GBP" },
          }),
      ],
      [
        "contact",
        () =>
          contact.result.current.mutateAsync({
            workspaceId: "ws-1",
            clientId: "c1",
            input: { name: "Pat", email: "pat@example.com" },
          }),
      ],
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
