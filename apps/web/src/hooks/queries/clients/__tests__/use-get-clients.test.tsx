import { ApiError } from "@/lib/api-request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useGetClient from "../use-get-client";
import useGetClientContacts from "../use-get-client-contacts";
import useGetClientProjects from "../use-get-client-projects";
import useGetClients from "../use-get-clients";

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

describe("useGetClients", () => {
  it("passes credentials", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper } = makeWrapper();
    renderHook(() => useGetClients("ws-1"), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
  });

  it("does not fetch without a workspace", () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useGetClients(undefined), { wrapper });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("surfaces a 403 as an error rather than an empty list", async () => {
    // An empty list would read as "you have no clients", which is a lie.
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useGetClients("ws-1"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
    expect((result.current.error as ApiError).status).toBe(403);
  });

  it("puts workspaceId in the URL, and includeArchived only when set", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper } = makeWrapper();
    renderHook(() => useGetClients("ws-1"), { wrapper });
    renderHook(() => useGetClients("ws-1", { includeArchived: true }), {
      wrapper,
    });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    const urls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.endsWith("/clients?workspaceId=ws-1"))).toBe(
      true,
    );
    expect(
      urls.some((u) => u.includes("workspaceId=ws-1&includeArchived=true")),
    ).toBe(true);
  });

  it("caches under ['clients', ws]", async () => {
    mockFetch.mockResolvedValue(ok([{ id: "c1" }]));
    const { wrapper, queryClient } = makeWrapper();
    renderHook(() => useGetClients("ws-1"), { wrapper });
    await waitFor(() =>
      expect(queryClient.getQueryData(["clients", "ws-1"])).toEqual([
        { id: "c1" },
      ]),
    );
  });
});

describe("single-client queries", () => {
  it("are disabled without their ids", () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useGetClient("ws-1", undefined), { wrapper });
    renderHook(() => useGetClient(undefined, "c1"), { wrapper });
    renderHook(() => useGetClientContacts("ws-1", undefined), { wrapper });
    renderHook(() => useGetClientProjects(undefined, "c1"), { wrapper });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fetch the right URLs under the right keys", async () => {
    mockFetch.mockResolvedValue(ok([]));
    const { wrapper, queryClient } = makeWrapper();
    renderHook(() => useGetClientContacts("ws-1", "c1"), { wrapper });
    renderHook(() => useGetClientProjects("ws-1", "c1"), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    const urls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.endsWith("/clients/c1/contacts"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/clients/c1/projects"))).toBe(true);
    await waitFor(() => {
      expect(
        queryClient.getQueryState(["clients", "ws-1", "c1", "contacts"]),
      ).toBeDefined();
      expect(
        queryClient.getQueryState(["clients", "ws-1", "c1", "projects"]),
      ).toBeDefined();
    });
  });
});

describe("ApiError", () => {
  it("surfaces a 400's error.errors as fieldErrors", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          message: "Give the client a name.",
          code: "VAL_001",
          statusCode: 400,
          errors: [{ field: "name", message: "Give the client a name." }],
        },
      }),
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useGetClient("ws-1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    const error = result.current.error as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe("VAL_001");
    expect(error.message).toBe("Give the client a name.");
    expect(error.fieldErrors).toEqual([
      { field: "name", message: "Give the client a name." },
    ]);
    expect(error.fieldMessage("name")).toBe("Give the client a name.");
  });
});
