import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientListItemDto } from "@/fetchers/clients/types";

// The page reads permissions through useRBACAuth().hasPermission; the tests
// drive it from this list, so a misspelled key in the page fails a test.
let grantedPermissions: string[] = [];
let mockWorkspace: { id: string; name: string } | null = {
  id: "ws-1",
  name: "Acme",
};

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => grantedPermissions.includes(key),
  }),
}));

vi.mock("@/store/workspace", () => ({
  default: () => ({ workspace: mockWorkspace }),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => options,
  Link: ({
    to,
    params,
    children,
    ...rest
  }: {
    to: string;
    params?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a
      href={Object.entries(params ?? {}).reduce(
        (path, [key, value]) => path.replace(`$${key}`, value),
        to,
      )}
      {...rest}
    >
      {children}
    </a>
  ),
}));

import { ClientsPage } from "../clients";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function client(overrides: Partial<ClientListItemDto>): ClientListItemDto {
  return {
    id: "c-1",
    name: "Globex",
    legalName: null,
    currency: "USD",
    billingEmail: null,
    billingAddress: null,
    taxReference: null,
    notes: null,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    engagementCount: 2,
    openValueMinor: 150000,
    lastActivityAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function withPermissions(permissions: string[]) {
  grantedPermissions = permissions;
  return wrapper;
}

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canViewClients"];
  mockWorkspace = { id: "ws-1", name: "Acme" };
});

describe("ClientsPage", () => {
  it("shows skeletons while loading, not an empty state", () => {
    mockFetch.mockReturnValueOnce(new Promise(() => {}));
    render(<ClientsPage />, { wrapper });
    expect(screen.getAllByTestId("client-skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText(/no clients yet/i)).not.toBeInTheDocument();
  });

  it("does not fetch without a workspace", () => {
    mockWorkspace = null;
    render(<ClientsPage />, { wrapper });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("invites the first client only when the user may create one", async () => {
    mockFetch.mockReturnValue(jsonResponse([]));
    render(<ClientsPage />, {
      wrapper: withPermissions(["canViewClients", "canManageClients"]),
    });
    expect(
      screen.getByRole("button", { name: /new client/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/add your first client/i),
    ).toBeInTheDocument();
  });

  it("puts the + icon beside the New client label, not above it", async () => {
    mockFetch.mockReturnValue(jsonResponse([]));
    render(<ClientsPage />, {
      wrapper: withPermissions(["canViewClients", "canManageClients"]),
    });
    const button = screen.getByRole("button", { name: /new client/i });
    const icon = button.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(
      within(button)
        .getByText(/new client/i)
        .contains(icon),
    ).toBe(false);
  });

  it("does not offer creation to a viewer", async () => {
    mockFetch.mockReturnValue(jsonResponse([]));
    render(<ClientsPage />, { wrapper: withPermissions(["canViewClients"]) });
    expect(await screen.findByText(/no clients yet/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /new client/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/add your first client/i),
    ).not.toBeInTheDocument();
  });

  it("says it failed rather than showing an empty list", async () => {
    mockFetch.mockRejectedValueOnce(new Error("network"));
    render(<ClientsPage />, { wrapper });
    expect(
      await screen.findByText(/couldn't load clients/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no clients yet/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("hides archived clients behind a toggle", async () => {
    mockFetch.mockImplementation((url: string) =>
      jsonResponse(
        url.includes("includeArchived=true")
          ? [
              client({}),
              client({ id: "c-2", name: "Initech", isArchived: true }),
            ]
          : [client({})],
      ),
    );
    const user = userEvent.setup();
    render(<ClientsPage />, { wrapper });

    expect(await screen.findByText("Globex")).toBeInTheDocument();
    expect(screen.queryByText("Initech")).not.toBeInTheDocument();
    expect(mockFetch.mock.calls[0][0]).not.toContain("includeArchived");

    await user.click(screen.getByRole("switch", { name: /show archived/i }));

    const archivedRow = (await screen.findByText("Initech")).closest("tr");
    expect(archivedRow).not.toBeNull();
    expect(
      within(archivedRow as HTMLElement).getByText("Archived"),
    ).toBeVisible();
    expect(
      mockFetch.mock.calls.some(([url]) =>
        String(url).includes("includeArchived=true"),
      ),
    ).toBe(true);
  });

  it("renders open value in each client's own currency and links to the detail route", async () => {
    mockFetch.mockReturnValue(
      jsonResponse([
        client({
          id: "c-eur",
          name: "Euro Co",
          currency: "EUR",
          openValueMinor: 123456,
        }),
        client({
          id: "c-jpy",
          name: "Yen Co",
          currency: "JPY",
          openValueMinor: 5000,
        }),
      ]),
    );
    render(<ClientsPage />, { wrapper });

    const euroRow = (await screen.findByText("Euro Co")).closest(
      "tr",
    ) as HTMLElement;
    const yenRow = screen.getByText("Yen Co").closest("tr") as HTMLElement;
    expect(euroRow).toHaveTextContent(/€\s?1,234\.56/);
    expect(yenRow).toHaveTextContent(/¥\s?5,000/);
    expect(yenRow).not.toHaveTextContent(/50\.00/);
    expect(screen.getByRole("link", { name: "Euro Co" })).toHaveAttribute(
      "href",
      "/dashboard/clients/c-eur",
    );
    expect(
      screen.getByRole("columnheader", { name: "Fixed and budgeted value" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: /open engagement value/i }),
    ).not.toBeInTheDocument();
  });

  it("says every client is archived instead of 'No clients yet' when that is the case", async () => {
    mockFetch.mockImplementation((url: string) =>
      jsonResponse(
        url.includes("includeArchived=true")
          ? [client({ id: "c-2", name: "Initech", isArchived: true })]
          : [],
      ),
    );
    render(<ClientsPage />, {
      wrapper: withPermissions(["canViewClients", "canManageClients"]),
    });
    expect(
      await screen.findByText(
        "All clients are archived. Turn on Show archived to see them.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no clients yet/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/add your first client/i),
    ).not.toBeInTheDocument();
  });

  it("asks for archived clients only when the active list is empty", async () => {
    mockFetch.mockReturnValue(jsonResponse([client({})]));
    render(<ClientsPage />, { wrapper });
    await screen.findByText("Globex");
    expect(
      mockFetch.mock.calls.some(([url]) =>
        String(url).includes("includeArchived=true"),
      ),
    ).toBe(false);
  });

  it("shows only the refusal to a user refused the clients list (403): no toggle, no Retry", async () => {
    mockFetch.mockReturnValue(
      jsonResponse(
        {
          error: {
            message: "You do not have permission to do that in this workspace.",
            code: "AUTH_002",
          },
        },
        403,
      ),
    );
    render(<ClientsPage />, { wrapper: withPermissions([]) });
    expect(
      await screen.findByText(/do not have permission/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /show archived/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /retry/i }),
    ).not.toBeInTheDocument();
  });
});

describe("creating a client", () => {
  async function openForm() {
    const user = userEvent.setup();
    render(<ClientsPage />, {
      wrapper: withPermissions(["canViewClients", "canManageClients"]),
    });
    await screen.findByText(/add your first client/i);
    await user.click(screen.getByRole("button", { name: /new client/i }));
    return user;
  }

  it("posts the right body with credentials", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? jsonResponse(client({ id: "new" }), 201)
        : jsonResponse([]),
    );
    const user = await openForm();

    await user.type(screen.getByLabelText(/^name/i), "Hooli");
    await user.selectOptions(screen.getByLabelText(/currency/i), "EUR");
    await user.click(screen.getByRole("button", { name: /create client/i }));

    await waitFor(() => {
      const post = mockFetch.mock.calls.find(
        ([, init]) => init?.method === "POST",
      );
      expect(post).toBeDefined();
      const [url, init] = post as [string, RequestInit];
      expect(url).toContain("/clients");
      expect(init.credentials).toBe("include");
      expect(JSON.parse(init.body as string)).toMatchObject({
        workspaceId: "ws-1",
        name: "Hooli",
        currency: "EUR",
      });
    });
  });

  it("shows a 409 duplicate-name message next to the name field", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? jsonResponse(
            {
              error: {
                message: "A client with that name already exists",
                code: "CONFLICT",
                errors: [
                  {
                    field: "name",
                    message: "A client with that name already exists",
                  },
                ],
              },
            },
            409,
          )
        : jsonResponse([]),
    );
    const user = await openForm();
    await user.type(screen.getByLabelText(/^name/i), "Hooli");
    await user.click(screen.getByRole("button", { name: /create client/i }));

    const nameField = screen.getByLabelText(/^name/i);
    await waitFor(() =>
      expect(nameField).toHaveAccessibleDescription(
        /a client with that name already exists/i,
      ),
    );
    expect(nameField).toBeInvalid();
  });

  it("shows a form-level message when the error is not about a field", async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? jsonResponse({ error: { message: "Request failed" } }, 500)
        : jsonResponse([]),
    );
    const user = await openForm();
    await user.type(screen.getByLabelText(/^name/i), "Hooli");
    await user.click(screen.getByRole("button", { name: /create client/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't create the client/i,
    );
  });

  it("will not submit without a name", async () => {
    mockFetch.mockReturnValue(jsonResponse([]));
    const user = await openForm();
    await user.click(screen.getByRole("button", { name: /create client/i }));
    expect(
      mockFetch.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(false);
    expect(screen.getByLabelText(/^name/i)).toBeInvalid();
  });
});
