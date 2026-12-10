import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useWorkspaceStore from "@/store/workspace";

let granted: string[] = [];

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => granted.includes(key),
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => options,
}));

vi.mock("@/components/performance/lazy-dashboard-layout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { TimePage } from "../time";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;
const res = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TimePage />
    </QueryClientProvider>,
  );
}

let contextResponse: () => Promise<unknown>;

beforeEach(() => {
  contextResponse = async () => res({ timezone: "UTC" });
  mockFetch.mockReset();
  granted = [];
  useWorkspaceStore.setState({
    workspace: { id: "ws-1", name: "Acme" } as never,
  });
  mockFetch.mockImplementation(async (input: unknown) => {
    const url = String(input);
    if (url.includes("/time-entry/running")) return res(null);
    if (url.includes("/time-entry?")) return res([]);
    if (url.includes("/time-entry/context")) return contextResponse();
    if (url.includes("/project")) return res({ projects: [], pagination: {} });
    return res({}, 404);
  });
});

describe("Time page", () => {
  it("shows the timer and the log form side by side for a tracker", async () => {
    granted = ["canTrackTime"];
    renderPage();
    expect(
      await screen.findByRole("region", { name: /time tracker/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("form", { name: /log time/i })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText(/log your first hour/i)).toBeInTheDocument(),
    );
  });

  it("offers nothing to do without canTrackTime", () => {
    renderPage();
    expect(
      screen.getByText(/time tracking isn't available for your role/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/log your first hour/i)).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("asks for no entries until the workspace timezone is known", async () => {
    granted = ["canTrackTime"];
    contextResponse = () => new Promise(() => {});
    renderPage();
    expect(
      await screen.findAllByText(/loading the workspace timezone/i),
    ).not.toHaveLength(0);
    expect(
      mockFetch.mock.calls.some((c) => String(c[0]).includes("/time-entry?")),
    ).toBe(false);
  });

  it("shows an error, and fetches no entries, when the timezone fails", async () => {
    granted = ["canTrackTime"];
    contextResponse = async () =>
      res({ error: { message: "Workspace not found" } }, 404);
    renderPage();
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("alert")
          .some((a) => /workspace timezone/i.test(a.textContent ?? "")),
      ).toBe(true),
    );
    expect(
      mockFetch.mock.calls.some((c) => String(c[0]).includes("/time-entry?")),
    ).toBe(false);
  });
});
