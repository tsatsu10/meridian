import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngagementDto } from "@/fetchers/clients/types";

let grantedPermissions: string[] = [];

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => grantedPermissions.includes(key),
  }),
}));

import { EngagementPicker } from "../engagement-picker";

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

function engagement(over: Partial<EngagementDto>): EngagementDto {
  return {
    id: "e1",
    clientId: "c1",
    clientName: "Acme",
    clientIsArchived: false,
    name: "Website retainer",
    type: "retainer",
    status: "active",
    startsOn: null,
    endsOn: null,
    defaultBillRate: null,
    budgetAmount: null,
    budgetSeconds: null,
    period: "monthly",
    rollover: "expire",
    rolloverCapSeconds: null,
    roundingIncrementMinutes: 0,
    notes: null,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function respondWith(list: EngagementDto[]) {
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => list,
  });
}

const noop = () => {};

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canViewClients"];
});

describe("EngagementPicker", () => {
  it("groups engagements by client", async () => {
    respondWith([
      engagement({ id: "e1", clientName: "Acme", name: "Website" }),
      engagement({ id: "e2", clientName: "Globex", name: "Audit" }),
      engagement({ id: "e3", clientName: "Acme", name: "Support" }),
    ]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );

    const acme = await screen.findByRole("group", { name: "Acme" });
    expect(within(acme).getAllByRole("option")).toHaveLength(2);
    expect(
      within(acme).getByRole("option", { name: "Website" }),
    ).toBeInTheDocument();
    const globex = screen.getByRole("group", { name: "Globex" });
    expect(
      within(globex).getByRole("option", { name: "Audit" }),
    ).toBeInTheDocument();
  });

  it("offers an explicit internal option", async () => {
    respondWith([]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    expect(
      await screen.findByRole("option", { name: /internal — no client/i }),
    ).toBeInTheDocument();
  });

  it("has an accessible name", async () => {
    respondWith([]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    expect(
      await screen.findByRole("combobox", { name: /client engagement/i }),
    ).toBeInTheDocument();
  });

  it("starts unselected so the choice must be made", async () => {
    // Not defaulted to internal: leaving a client project unbilled
    // must be a decision someone made, not one they missed.
    respondWith([engagement({})]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    await screen.findByRole("option", { name: "Website retainer" });
    expect(screen.getByRole("combobox")).toHaveValue("");
  });

  it("omits archived engagements", async () => {
    respondWith([
      engagement({ id: "e1", name: "Live work" }),
      engagement({ id: "e2", name: "Old archived", isArchived: true }),
    ]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    await screen.findByRole("option", { name: "Live work" });
    expect(
      screen.queryByRole("option", { name: "Old archived" }),
    ).not.toBeInTheDocument();
  });

  it("omits engagements whose client is archived, unless one is the current value", async () => {
    respondWith([
      engagement({ id: "e1", name: "Live work" }),
      engagement({
        id: "e2",
        clientName: "Former Co",
        name: "Former retainer",
        clientIsArchived: true,
      }),
      engagement({
        id: "e3",
        clientName: "Former Co",
        name: "Former build",
        clientIsArchived: true,
      }),
    ]);
    render(
      <EngagementPicker workspaceId="ws-1" value="e3" onChange={noop} />,
      { wrapper },
    );
    await screen.findByRole("option", { name: "Live work" });
    expect(
      screen.queryByRole("option", { name: /Former retainer/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Former build (client archived)" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("e3");
  });

  it("omits closed engagements", async () => {
    respondWith([
      engagement({ id: "e1", name: "Live work" }),
      engagement({ id: "e2", name: "Finished work", status: "closed" }),
    ]);
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    await screen.findByRole("option", { name: "Live work" });
    expect(
      screen.queryByRole("option", { name: /Finished work/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps the project's current engagement visible even once closed", async () => {
    respondWith([
      engagement({ id: "e2", name: "Finished work", status: "closed" }),
    ]);
    render(<EngagementPicker workspaceId="ws-1" value="e2" onChange={noop} />, {
      wrapper,
    });
    expect(
      await screen.findByRole("option", { name: /Finished work \(closed\)/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("e2");
  });

  it("reports internal as null and an engagement as its id", async () => {
    respondWith([engagement({ id: "e1", name: "Website" })]);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <EngagementPicker
        workspaceId="ws-1"
        value={undefined}
        onChange={onChange}
      />,
      { wrapper },
    );
    await screen.findByRole("option", { name: "Website" });
    await user.selectOptions(screen.getByRole("combobox"), "Website");
    expect(onChange).toHaveBeenLastCalledWith("e1");
    await user.selectOptions(
      screen.getByRole("combobox"),
      screen.getByRole("option", { name: /internal — no client/i }),
    );
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("shows null as Internal", async () => {
    respondWith([]);
    render(
      <EngagementPicker workspaceId="ws-1" value={null} onChange={noop} />,
      { wrapper },
    );
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: /internal — no client/i }),
      ).toHaveProperty("selected", true),
    );
  });

  it("without canViewClients offers only Internal and makes no request", async () => {
    grantedPermissions = [];
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    expect(
      screen.getByRole("option", { name: /internal — no client/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("group", { hidden: true }),
    ).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("without canViewClients shows an existing link read-only", () => {
    grantedPermissions = [];
    render(<EngagementPicker workspaceId="ws-1" value="e9" onChange={noop} />, {
      wrapper,
    });
    expect(
      screen.getByRole("option", { name: "Linked to an engagement" }),
    ).toHaveProperty("selected", true);
    expect(
      screen.getByRole("option", { name: /internal — no client/i }),
    ).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows an error, not an empty picker, when loading fails", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: "boom" } }),
    });
    render(
      <EngagementPicker workspaceId="ws-1" value={undefined} onChange={noop} />,
      { wrapper },
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't load engagements/i);
  });

  it("shows an inline error tied to the select", async () => {
    respondWith([]);
    render(
      <EngagementPicker
        workspaceId="ws-1"
        value="e1"
        onChange={noop}
        error="That engagement is closed."
      />,
      { wrapper },
    );
    const select = await screen.findByRole("combobox");
    const alert = screen.getByText("That engagement is closed.");
    expect(alert).toHaveAttribute("role", "alert");
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select.getAttribute("aria-describedby")).toContain(alert.id);
  });

  it("can be disabled", async () => {
    respondWith([]);
    render(
      <EngagementPicker
        workspaceId="ws-1"
        value={undefined}
        onChange={noop}
        disabled
      />,
      { wrapper },
    );
    expect(await screen.findByRole("combobox")).toBeDisabled();
  });
});
