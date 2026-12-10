import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RateCardDto } from "@/fetchers/rate-cards/types";
import { RateCardForm } from "../rate-card-form";

vi.mock("@/hooks/queries/workspace-users/use-get-workspace-users", () => ({
  default: () => ({
    data: [
      { id: "u1", email: "ada@x.com", name: "Ada Lovelace" },
      { id: "u2", email: "bob@x.com", name: null },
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

const card = (over: Partial<RateCardDto> = {}): RateCardDto => ({
  id: "rc1",
  workspaceId: "ws1",
  engagementId: "e1",
  userId: "u1",
  role: null,
  billRate: 10000,
  costRate: 6000,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  isCurrent: true,
  ...over,
});

function respondOk(body: unknown = card(), status = 201) {
  mockFetch.mockResolvedValue({ ok: true, status, json: async () => body });
}

const base = {
  workspaceId: "ws1",
  engagementId: "e1",
  currency: "GBP",
  canManageClients: true,
};

const lastBody = () =>
  JSON.parse(mockFetch.mock.calls[mockFetch.mock.calls.length - 1][1].body);

beforeEach(() => mockFetch.mockReset());

describe("RateCardForm", () => {
  it("submits money as minor units for a person on the engagement", async () => {
    respondOk();
    const user = userEvent.setup();
    render(<RateCardForm {...base} />, { wrapper });
    await user.selectOptions(screen.getByLabelText(/^person/i), "u1");
    await user.type(screen.getByLabelText(/bill rate/i), "125.00");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody()).toEqual({
      workspaceId: "ws1",
      engagementId: "e1",
      userId: "u1",
      billRate: 12500,
    });
    expect(mockFetch.mock.calls[0][1].method).toBe("POST");
  });

  it("sends a role (and no user) when the rate is for a role", async () => {
    respondOk();
    const user = userEvent.setup();
    render(<RateCardForm {...base} />, { wrapper });
    await user.click(screen.getByRole("radio", { name: /a role/i }));
    await user.selectOptions(screen.getByLabelText(/^role/i), "team-lead");
    await user.type(screen.getByLabelText(/bill rate/i), "90");
    await user.type(screen.getByLabelText(/cost rate/i), "50.5");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody()).toEqual({
      workspaceId: "ws1",
      engagementId: "e1",
      role: "team-lead",
      billRate: 9000,
      costRate: 5050,
    });
  });

  it("explains that a change applies to future entries only", () => {
    render(<RateCardForm {...base} />, { wrapper });
    expect(
      screen.getByText(/applies to time logged from now on/i),
    ).toBeInTheDocument();
  });

  it("hides cost rates and all controls from anyone who cannot manage clients", () => {
    render(<RateCardForm {...base} canManageClients={false} />, { wrapper });
    expect(screen.queryByLabelText(/cost rate/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/bill rate/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("rejects a rate that is not money, without calling the API", async () => {
    const user = userEvent.setup();
    render(<RateCardForm {...base} />, { wrapper });
    await user.selectOptions(screen.getByLabelText(/^person/i), "u1");
    await user.type(screen.getByLabelText(/bill rate/i), "12.345");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/rate/i);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("requires a person when the rate is for a person", async () => {
    const user = userEvent.setup();
    render(<RateCardForm {...base} />, { wrapper });
    await user.type(screen.getByLabelText(/bill rate/i), "10");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /choose a person/i,
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("workspace scope posts no engagement, user or role", async () => {
    respondOk();
    const user = userEvent.setup();
    render(<RateCardForm workspaceId="ws1" currency="GBP" canManageClients />, {
      wrapper,
    });
    await user.type(screen.getByLabelText(/bill rate/i), "75");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody()).toEqual({ workspaceId: "ws1", billRate: 7500 });
  });

  it("a fixed person scope posts that user", async () => {
    respondOk();
    const user = userEvent.setup();
    render(
      <RateCardForm
        workspaceId="ws1"
        userId="u2"
        currency="GBP"
        canManageClients
      />,
      { wrapper },
    );
    await user.type(screen.getByLabelText(/bill rate/i), "60");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(lastBody()).toEqual({
      workspaceId: "ws1",
      userId: "u2",
      billRate: 6000,
    });
  });

  it("changing a rate PATCHes a superseding card, never a delete", async () => {
    respondOk(card({ id: "rc2", billRate: 15000 }));
    const user = userEvent.setup();
    render(<RateCardForm {...base} supersede={card()} />, { wrapper });
    expect(screen.queryByLabelText(/^person/i)).not.toBeInTheDocument();
    const bill = screen.getByLabelText(/bill rate/i);
    expect(bill).toHaveValue("100.00");
    await user.clear(bill);
    await user.type(bill, "150");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toContain("/rate-cards/rc1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ billRate: 15000, costRate: 6000 });
  });

  it("shows a field error from a 400 against that field", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          message: "Bill rate is too high.",
          code: "VAL_001",
          errors: [{ field: "billRate", message: "Bill rate is too high." }],
        },
      }),
    });
    const user = userEvent.setup();
    render(<RateCardForm {...base} />, { wrapper });
    await user.selectOptions(screen.getByLabelText(/^person/i), "u1");
    await user.type(screen.getByLabelText(/bill rate/i), "1");
    await user.click(screen.getByRole("button", { name: /save rate/i }));
    expect(
      await screen.findByText("Bill rate is too high."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/bill rate/i)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
