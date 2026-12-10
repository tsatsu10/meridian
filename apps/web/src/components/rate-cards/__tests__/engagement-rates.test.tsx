import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngagementDto } from "@/fetchers/clients/types";
import type { RateCardDto } from "@/fetchers/rate-cards/types";
import { EngagementRates } from "../engagement-rates";

vi.mock("@/hooks/queries/workspace-users/use-get-workspace-users", () => ({
  default: () => ({
    data: [{ id: "u1", email: "ada@x.com", name: "Ada Lovelace" }],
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

const engagement = {
  id: "e1",
  name: "Work",
  defaultBillRate: 12500,
} as EngagementDto;

const card = (over: Partial<RateCardDto>): RateCardDto => ({
  id: "rc",
  workspaceId: "ws1",
  engagementId: "e1",
  userId: null,
  role: null,
  billRate: 10000,
  effectiveFrom: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  isCurrent: true,
  ...over,
});

function serve(cards: RateCardDto[]) {
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => cards,
  });
}

const props = {
  workspaceId: "ws1",
  engagement,
  currency: "GBP",
};

beforeEach(() => mockFetch.mockReset());

describe("EngagementRates", () => {
  it("shows the effective rate and where it came from", async () => {
    serve([]);
    render(<EngagementRates {...props} canManageClients />, { wrapper });
    expect(await screen.findByText(/engagement default/i)).toBeInTheDocument();
    expect(screen.getByText(/£125\.00\/h/)).toBeInTheDocument();
    expect(screen.getByText(/own form/i)).toBeInTheDocument();
  });

  it("labels person and role cards by rung and ignores superseded ones", async () => {
    serve([
      card({ id: "a", userId: "u1", billRate: 15000 }),
      card({ id: "b", role: "team-lead", billRate: 9000 }),
      card({ id: "c", userId: "u1", billRate: 1, isCurrent: false }),
    ]);
    render(<EngagementRates {...props} canManageClients />, { wrapper });
    expect(
      await screen.findByText(/person on this engagement/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/role on this engagement/i)).toBeInTheDocument();
    expect(screen.getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect(screen.getByText(/£150\.00\/h/)).toBeInTheDocument();
    expect(screen.getByText(/£90\.00\/h/)).toBeInTheDocument();
    expect(screen.queryByText(/£0\.01/)).not.toBeInTheDocument();
  });

  it("read-only viewers see rates but no form controls and no cost", async () => {
    serve([card({ userId: "u1", billRate: 15000 })]);
    render(<EngagementRates {...props} canManageClients={false} />, {
      wrapper,
    });
    expect(
      await screen.findByText(/person on this engagement/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/cost/i)).not.toBeInTheDocument();
  });

  it("managers can open a change form on a card", async () => {
    serve([card({ userId: "u1", billRate: 15000, costRate: 8000 })]);
    render(<EngagementRates {...props} canManageClients />, { wrapper });
    expect(await screen.findByText(/cost £80\.00\/h/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /change rate for ada lovelace/i }),
    ).toBeInTheDocument();
  });
});
