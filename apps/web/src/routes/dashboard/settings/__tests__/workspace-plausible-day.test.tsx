import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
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

vi.mock("@/hooks/queries/workspace-users/use-get-workspace-users", () => ({
  default: () => ({ data: [] }),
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

const settingsBody = {
  id: "ws-1",
  name: "Acme",
  description: null,
  logo: null,
  slug: "acme",
  ownerId: "u-1",
  ownerEmail: "owner@example.com",
  ownerName: "Owner",
  memberCount: 1,
  timezone: "UTC",
  plausibleDaySeconds: 36000,
};

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canManageWorkspaceSettings"];
  mockFetch.mockImplementation((url: string) =>
    String(url).includes("/rate-cards")
      ? jsonResponse([])
      : jsonResponse(settingsBody),
  );
});

const patches = () =>
  mockFetch.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("plausible-day threshold control", () => {
  it("shows the stored seconds as hours, with its explanation", async () => {
    render(<WorkspaceSettings />, { wrapper });
    const input = await screen.findByLabelText(
      /flag a timer as needing review after/i,
    );
    await waitFor(() => expect(input).toHaveValue(10));
    expect(
      screen.getByText(
        /kept but held out of billable time until someone confirms them/i,
      ),
    ).toBeInTheDocument();
  });

  it("sends the new value as seconds", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    const input = await screen.findByLabelText(
      /flag a timer as needing review after/i,
    );
    await waitFor(() => expect(input).toHaveValue(10));
    await user.clear(input);
    await user.type(input, "7.5");
    mockFetch.mockImplementation(() => jsonResponse({ message: "ok" }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(patches()[0][1].body).plausibleDaySeconds).toBe(27000);
  });

  it("does not resend an unchanged threshold with another edit", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    await screen.findByLabelText(/flag a timer as needing review after/i);
    await user.type(await screen.findByLabelText(/workspace name/i), "x");
    mockFetch.mockImplementation(() => jsonResponse({ message: "ok" }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(patches()[0][1].body)).not.toHaveProperty(
      "plausibleDaySeconds",
    );
  });

  it("refuses an out-of-range value on the field and sends nothing", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSettings />, { wrapper });
    const input = await screen.findByLabelText(
      /flag a timer as needing review after/i,
    );
    await waitFor(() => expect(input).toHaveValue(10));
    await user.clear(input);
    await user.type(input, "30");
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(
      await screen.findByText(/between 1 and 24 hours/i),
    ).toBeInTheDocument();
    expect(patches()).toHaveLength(0);
  });

  it("is hidden from someone who cannot edit workspace settings", async () => {
    grantedPermissions = [];
    render(<WorkspaceSettings />, { wrapper });
    await screen.findByLabelText(/timezone/i);
    expect(
      screen.queryByLabelText(/flag a timer as needing review after/i),
    ).toBeNull();
  });
});

describe("Rates section on the settings page", () => {
  it("appears for a client viewer and not for others", async () => {
    grantedPermissions = ["canViewClients"];
    const first = render(<WorkspaceSettings />, { wrapper });
    expect(
      await screen.findByRole("heading", { name: /rates/i }),
    ).toBeInTheDocument();
    first.unmount();

    grantedPermissions = ["canManageWorkspaceSettings"];
    render(<WorkspaceSettings />, { wrapper });
    await screen.findByLabelText(/timezone/i);
    expect(screen.queryByRole("heading", { name: /^rates$/i })).toBeNull();
  });
});
