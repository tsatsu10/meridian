import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useWorkspaceStore from "@/store/workspace";

let granted: string[] = [];

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => granted.includes(key),
  }),
}));

import { UnbilledPanel } from "../unbilled-panel";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;
const res = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

function renderPanel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<UnbilledPanel />, { wrapper: Wrapper });
}

const clientRows = [
  {
    id: "c1",
    name: "Acme",
    currency: "USD",
    seconds: 45000,
    unpricedSeconds: 0,
    amount: 125050,
  },
  {
    id: "c2",
    name: "Globex",
    currency: "EUR",
    seconds: 7200,
    unpricedSeconds: 7200,
    amount: 20000,
  },
];

beforeEach(() => {
  mockFetch.mockReset();
  granted = ["canViewClients"];
  useWorkspaceStore.setState({
    workspace: { id: "ws-1", name: "Acme" } as never,
  });
  mockFetch.mockImplementation(async () => res(clientRows));
});

describe("UnbilledPanel", () => {
  it("renders each row's amount in its own currency with no mixed total", async () => {
    renderPanel();
    const acme = await screen.findByRole("row", { name: /Acme/ });
    expect(acme).toHaveTextContent("12.5h");
    expect(acme).toHaveTextContent("$1,250.50");
    const globex = screen.getByRole("row", { name: /Globex/ });
    expect(globex).toHaveTextContent("2.0h");
    expect(globex).toHaveTextContent("€200.00");
    expect(screen.queryByText(/total/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /hours/i }),
    ).toBeInTheDocument();
  });

  it("states what it counts", async () => {
    renderPanel();
    await screen.findByRole("table");
    expect(
      screen.getByText(/not yet invoiced.*flagged for review/i),
    ).toBeInTheDocument();
  });

  it("shows a visible note when time has no rate", async () => {
    renderPanel();
    expect(await screen.findByText("2.0h without a rate")).toBeInTheDocument();
    expect(screen.getAllByText(/without a rate/)).toHaveLength(1);
  });

  it("shows an empty state", async () => {
    mockFetch.mockImplementation(async () => res([]));
    renderPanel();
    expect(await screen.findByText("No unbilled time.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("hides Person without canManageClients and shows it with", async () => {
    const first = renderPanel();
    await screen.findByRole("table");
    const select = screen.getByLabelText(/group by/i);
    expect(select).toHaveTextContent("Client");
    expect(select).toHaveTextContent("Engagement");
    expect(select).not.toHaveTextContent("Person");
    first.unmount();

    granted = ["canViewClients", "canManageClients"];
    renderPanel();
    await screen.findByRole("table");
    expect(screen.getByLabelText(/group by/i)).toHaveTextContent("Person");
  });

  it("renders nothing and requests nothing without canViewClients", async () => {
    granted = [];
    const { container } = renderPanel();
    expect(container).toBeEmptyDOMElement();
    await new Promise((r) => setTimeout(r, 20));
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([403, 500])(
    "surfaces a %i as an error, not an empty table",
    async (status) => {
      mockFetch.mockImplementation(async () =>
        res({ error: "nope", message: "nope" }, status),
      );
      renderPanel();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /unbilled time/i,
      );
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(screen.queryByText("No unbilled time.")).not.toBeInTheDocument();
    },
  );

  it("requests the new grouping when the selector changes", async () => {
    granted = ["canViewClients", "canManageClients"];
    const user = userEvent.setup();
    renderPanel();
    await screen.findByRole("table");
    expect(String(mockFetch.mock.calls[0][0])).toContain("groupBy=client");
    await user.selectOptions(screen.getByLabelText(/group by/i), "person");
    await waitFor(() =>
      expect(
        mockFetch.mock.calls.some((c) =>
          String(c[0]).includes("groupBy=person"),
        ),
      ).toBe(true),
    );
  });
});
