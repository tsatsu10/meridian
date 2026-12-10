import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let grantedPermissions: string[] = [];

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => grantedPermissions.includes(key),
  }),
}));

vi.mock("@/store/workspace", () => {
  const state = { workspace: { id: "ws-1", name: "Acme" } };
  return {
    useWorkspaceStore: (selector: (s: typeof state) => unknown) =>
      selector(state),
  };
});

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => options,
  useNavigate: () => vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/components/performance/lazy-dashboard-layout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { WorkspaceSettings } from "../workspace";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

function settingsBody(timezone: string) {
  return {
    id: "ws-1",
    name: "Acme",
    description: null,
    logo: null,
    slug: "acme",
    ownerId: "u-1",
    ownerEmail: "owner@example.com",
    ownerName: "Owner",
    memberCount: 1,
    timezone,
  };
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

// jsdom lacks the pointer and scroll APIs Radix Select calls on open.
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canManageWorkspaceSettings"];
  mockFetch.mockImplementation(() =>
    jsonResponse(settingsBody("Africa/Accra")),
  );
});

async function openTimezone() {
  const trigger = await screen.findByRole("combobox", { name: /timezone/i });
  await userEvent.click(trigger);
  return trigger;
}

describe("workspace timezone control", () => {
  it("shows the workspace's current timezone", async () => {
    render(<WorkspaceSettings />, { wrapper });
    const trigger = await screen.findByRole("combobox", { name: /timezone/i });
    await waitFor(() => expect(trigger).toHaveTextContent("Africa/Accra"));
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/workspaces/ws-1/settings"),
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("says what the timezone decides", async () => {
    render(<WorkspaceSettings />, { wrapper });
    expect(
      await screen.findByText(
        /decides which day time is logged against, and when billing periods end/i,
      ),
    ).toBeInTheDocument();
  });

  it("offers real IANA zones, not an offset", async () => {
    render(<WorkspaceSettings />, { wrapper });
    await openTimezone();
    expect(
      await screen.findByRole("option", { name: "Africa/Accra" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "UTC" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /^[+-]/ })).toBeNull();
  });

  it("warns, and confirms before saving, when the zone changes", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    await openTimezone();
    await user.click(
      await screen.findByRole("option", { name: "America/New_York" }),
    );
    expect(
      screen.getByText(/already-logged time may move/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText(/already-logged time may move/i),
    ).toBeTruthy();
    // Nothing is sent until the user confirms.
    expect(
      mockFetch.mock.calls.filter(([, init]) => init?.method === "PATCH"),
    ).toHaveLength(0);

    mockFetch.mockImplementation(() => jsonResponse({ message: "ok" }));
    await user.click(
      within(dialog).getByRole("button", { name: /change timezone/i }),
    );
    await waitFor(() => {
      const patch = mockFetch.mock.calls.find(
        ([, init]) => init?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      expect(patch?.[1].credentials).toBe("include");
      expect(JSON.parse(patch?.[1].body).timezone).toBe("America/New_York");
    });
  });

  it("does not warn when the saved zone is re-selected", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    await openTimezone();
    await user.click(
      await screen.findByRole("option", { name: "Africa/Accra" }),
    );
    expect(screen.queryByText(/already-logged time may move/i)).toBeNull();
  });

  it("disables the control for someone who cannot manage the workspace", async () => {
    grantedPermissions = [];
    render(<WorkspaceSettings />, { wrapper });
    const trigger = await screen.findByRole("combobox", { name: /timezone/i });
    expect(trigger).toBeDisabled();
    expect(
      screen.getByText(/only workspace managers can change the timezone/i),
    ).toBeInTheDocument();
  });

  it("sends no timezone key when saving an unrelated field", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    const name = await screen.findByLabelText(/workspace name/i);
    await waitFor(() => expect(name).toHaveValue("Acme"));
    await user.type(name, " Ltd");
    mockFetch.mockImplementation(() => jsonResponse({ message: "ok" }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      const patch = mockFetch.mock.calls.find(
        ([, init]) => init?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      const body = JSON.parse(patch?.[1].body);
      expect(body.name).toBe("Acme Ltd");
      expect("timezone" in body).toBe(false);
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
