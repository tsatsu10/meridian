import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useGetClient from "@/hooks/queries/clients/use-get-client";
import {
  addContact,
  archiveClient,
  getClientProjects,
  getContacts,
  removeContact,
  updateClient,
  updateContact,
} from "../clients";
import {
  archiveEngagement,
  getEngagement,
  updateEngagement,
} from "../../engagements/engagements";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

// A route param is attacker-controlled: /dashboard/clients/..%2F..%2Fx decodes
// to "../../x" and must stay one path segment on the way to the API.
const EVIL = "../../workspace/x";
const ENCODED = "..%2F..%2Fworkspace%2Fx";

function lastUrl(): string {
  return String(mockFetch.mock.calls.at(-1)?.[0]);
}

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({}),
  });
});

describe("id path segments are encoded", () => {
  it("useGetClient keeps a traversal id inside one segment", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    renderHook(() => useGetClient("ws-1", EVIL), { wrapper });
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastUrl()).toContain(`/clients/${ENCODED}`);
    expect(lastUrl()).not.toContain("/clients/../");
  });

  it("client fetchers", async () => {
    for (const call of [
      () => updateClient(EVIL, {}),
      () => archiveClient(EVIL),
      () => getClientProjects(EVIL),
      () => getContacts(EVIL),
      () => addContact(EVIL, { name: "a", email: "a@b.c" }),
    ]) {
      await call();
      expect(lastUrl()).toContain(`/clients/${ENCODED}`);
      expect(lastUrl()).not.toContain("../");
    }
  });

  it("contact id paths", async () => {
    await updateContact("c-1", EVIL, {});
    expect(lastUrl()).toContain(`/clients/c-1/contacts/${ENCODED}`);
    await removeContact(EVIL, EVIL);
    expect(lastUrl()).toContain(`/clients/${ENCODED}/contacts/${ENCODED}`);
    expect(lastUrl()).not.toContain("../");
  });

  it("engagement id paths", async () => {
    for (const call of [
      () => getEngagement(EVIL),
      () => updateEngagement(EVIL, {}),
      () => archiveEngagement(EVIL),
    ]) {
      await call();
      expect(lastUrl()).toContain(`/engagements/${ENCODED}`);
      expect(lastUrl()).not.toContain("../");
    }
  });
});
