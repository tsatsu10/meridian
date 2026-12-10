import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RateCardDto } from "@/fetchers/rate-cards/types";
import { WorkspaceRates } from "../workspace-rates";

vi.mock("@/hooks/queries/workspace-users/use-get-workspace-users", () => ({
  default: () => ({
    data: [
      { id: "u1", email: "ada@x.com", name: "Ada Lovelace" },
      { id: "u2", email: "bob@x.com", name: "Bob Byte" },
    ],
  }),
}));

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const card = (over: Partial<RateCardDto>): RateCardDto => ({
  id: "rc",
  workspaceId: "ws1",
  engagementId: null,
  userId: null,
  role: null,
  billRate: 10000,
  costRate: 6000,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  isCurrent: true,
  ...over,
});

const CARDS: RateCardDto[] = [
  card({ id: "ws-default", billRate: 8000, costRate: 4000 }),
  card({ id: "ws-old", billRate: 1, isCurrent: false }),
  card({ id: "ada", userId: "u1", billRate: 15000, costRate: 9000 }),
  // Not standard rates: belong to an engagement or a role.
  card({ id: "eng", engagementId: "e1", userId: "u2", billRate: 77700 }),
  card({ id: "role", role: "team-lead", billRate: 66600 }),
];

function serve(cards: RateCardDto[]) {
  mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH")
      return { ok: true, status: 201, json: async () => cards[0] };
    return { ok: true, status: 200, json: async () => cards };
  });
}

const writes = () =>
  mockFetch.mock.calls.filter(([, init]) =>
    ["POST", "PATCH"].includes(init?.method),
  );

const props = { workspaceId: "ws1", currency: "USD" };

beforeEach(() => mockFetch.mockReset());

describe("WorkspaceRates", () => {
  it("shows the workspace default with its origin, and person rates", async () => {
    serve(CARDS);
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    expect(await screen.findByText(/\$80\.00\/h/)).toBeInTheDocument();
    expect(screen.getByText(/— workspace default/i)).toBeInTheDocument();
    expect(screen.getByText(/\$150\.00\/h/)).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    // Superseded, engagement and role cards are not standard rates.
    expect(screen.queryByText(/\$0\.01/)).toBeNull();
    expect(screen.queryByText(/\$777/)).toBeNull();
    expect(screen.queryByText(/\$666/)).toBeNull();
  });

  it("says rates are not converted and apply from now on", async () => {
    serve(CARDS);
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    expect(
      await screen.findByText(
        /used in each client's own currency — rates are not converted/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/applies to time logged from now on/i).length,
    ).toBeGreaterThan(0);
  });

  it("sets a person's standard rate with userId and minor units", async () => {
    serve(CARDS);
    const user = userEvent.setup();
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    await screen.findByText("Ada Lovelace");
    await user.click(
      screen.getByRole("button", { name: /add a person rate/i }),
    );
    await user.selectOptions(screen.getByLabelText(/^person/i), "u2");
    await user.type(screen.getByLabelText(/bill rate/i), "95.50");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [, init] = writes()[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      workspaceId: "ws1",
      userId: "u2",
      billRate: 9550,
    });
  });

  it("changes the workspace default by superseding, never deleting", async () => {
    serve(CARDS);
    const user = userEvent.setup();
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    await screen.findByText(/\$80\.00\/h/);
    await user.click(
      screen.getByRole("button", { name: /change workspace default rate/i }),
    );
    const input = screen.getByLabelText(/bill rate/i);
    await user.clear(input);
    await user.type(input, "90");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [url, init] = writes()[0];
    expect(init.method).toBe("PATCH");
    expect(url).toContain("/rate-cards/ws-default");
    expect(JSON.parse(init.body).billRate).toBe(9000);
    expect(mockFetch.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(
      false,
    );
  });

  it("offers to set a default when there is none", async () => {
    serve([]);
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    expect(
      await screen.findByText(/no workspace default rate is set/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /set workspace default rate/i }),
    ).toBeInTheDocument();
  });

  it("shows cost to a client manager but never to a viewer", async () => {
    serve(CARDS);
    const { unmount } = render(<WorkspaceRates {...props} canManageClients />, {
      wrapper,
    });
    expect(await screen.findAllByText(/cost .*\$40\.00\/h/i)).not.toHaveLength(
      0,
    );
    unmount();

    // The API omits costRate for viewers; the UI must not render it even if
    // a stale payload carried one.
    serve(CARDS);
    render(<WorkspaceRates {...props} canManageClients={false} />, { wrapper });
    await screen.findByText(/\$80\.00\/h/);
    expect(screen.queryByText(/cost/i)).toBeNull();
  });

  it("is read-only for a viewer: no form controls at all", async () => {
    serve(CARDS);
    const { container } = render(
      <WorkspaceRates {...props} canManageClients={false} />,
      { wrapper },
    );
    await screen.findByText("Ada Lovelace");
    expect(within(container).queryAllByRole("button")).toHaveLength(0);
    expect(within(container).queryAllByRole("textbox")).toHaveLength(0);
    expect(within(container).queryAllByRole("combobox")).toHaveLength(0);
    expect(writes()).toHaveLength(0);
  });

  it("shows a field error from the server next to the field", async () => {
    mockFetch.mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === "POST"
        ? {
            ok: false,
            status: 400,
            json: async () => ({
              error: {
                code: "VAL_001",
                message: "Validation failed",
                errors: [{ field: "billRate", message: "Rate is too large" }],
              },
            }),
          }
        : { ok: true, status: 200, json: async () => [] },
    );
    const user = userEvent.setup();
    render(<WorkspaceRates {...props} canManageClients />, { wrapper });
    await user.click(
      await screen.findByRole("button", {
        name: /set workspace default rate/i,
      }),
    );
    await user.type(screen.getByLabelText(/bill rate/i), "5");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    expect(await screen.findByText("Rate is too large")).toBeInTheDocument();
  });
});
