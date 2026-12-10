import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClientDto,
  ClientProjectDto,
  ContactDto,
  EngagementDto,
} from "@/fetchers/clients/types";

let grantedPermissions: string[] = [];
const mockWorkspace = { id: "ws-1", name: "Acme" };

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => grantedPermissions.includes(key),
  }),
}));

vi.mock("@/store/workspace", () => ({
  default: () => ({ workspace: mockWorkspace }),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    ...options,
    useParams: () => ({ clientId: "c-1" }),
  }),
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

import { ClientDetailPage } from "../clients_.$clientId";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

const baseClient: ClientDto = {
  id: "c-1",
  name: "Globex",
  legalName: "Globex GmbH",
  currency: "EUR",
  billingEmail: "ap@globex.test",
  billingAddress: null,
  taxReference: null,
  notes: null,
  isArchived: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function contact(overrides: Partial<ContactDto>): ContactDto {
  return {
    id: "k-1",
    clientId: "c-1",
    name: "Ada Lovelace",
    email: "ada@globex.test",
    roleTitle: null,
    phone: null,
    isPrimary: false,
    userId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function engagement(overrides: Partial<EngagementDto>): EngagementDto {
  return {
    id: "e-1",
    clientId: "c-1",
    clientName: "Globex",
    clientIsArchived: false,
    name: "Support retainer",
    type: "retainer",
    status: "active",
    startsOn: "2026-02-01",
    endsOn: null,
    defaultBillRate: null,
    budgetAmount: 250000,
    budgetSeconds: null,
    period: "monthly",
    rollover: "expire",
    rolloverCapSeconds: null,
    roundingIncrementMinutes: 0,
    notes: null,
    isArchived: false,
    createdAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

const project: ClientProjectDto = {
  id: "p-1",
  name: "Website rebuild",
  slug: "website",
  icon: null,
  status: "active",
  priority: null,
  dueDate: null,
  engagementId: "e-1",
  engagementName: "Support retainer",
};

type Data = {
  client?: ClientDto | { status: number };
  contacts?: ContactDto[];
  engagements?: EngagementDto[];
  projects?: ClientProjectDto[];
};

function serve(data: Data = {}) {
  mockFetch.mockImplementation((url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") return jsonResponse({ id: "x", success: true });
    if (url.includes("/clients/c-1/contacts"))
      return jsonResponse(data.contacts ?? []);
    if (url.includes("/clients/c-1/projects"))
      return jsonResponse(data.projects ?? []);
    if (url.includes("/clients/c-1")) {
      const c = data.client ?? baseClient;
      return "status" in c
        ? jsonResponse({ error: { message: "Client not found" } }, c.status)
        : jsonResponse(c);
    }
    if (url.includes("/engagements"))
      return jsonResponse(data.engagements ?? []);
    return jsonResponse([]);
  });
}

function calls(method: string) {
  return mockFetch.mock.calls.filter(
    ([, init]) => (init?.method ?? "GET") === method,
  );
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function renderPage(permissions: string[] = ["canViewClients"]) {
  grantedPermissions = permissions;
  return render(<ClientDetailPage clientId="c-1" />, { wrapper });
}

const MANAGE = ["canViewClients", "canManageClients"];

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canViewClients"];
});

describe("ClientDetailPage", () => {
  it("shows contacts, engagements and projects", async () => {
    serve({
      contacts: [contact({ name: "Ada Lovelace" })],
      engagements: [engagement({})],
      projects: [project],
    });
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "Globex" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(await screen.findByText("Support retainer")).toBeInTheDocument();
    const link = await screen.findByRole("link", { name: "Website rebuild" });
    expect(link).toHaveAttribute(
      "href",
      "/dashboard/workspace/ws-1/project/p-1/board",
    );
    expect(
      screen.getByText(/Engagement: Support retainer/),
    ).toBeInTheDocument();
    for (const name of ["Contacts", "Engagements", "Projects"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
  });

  it("marks the primary contact in text", async () => {
    serve({
      contacts: [
        contact({ id: "k-1", name: "Ada Lovelace", isPrimary: true }),
        contact({ id: "k-2", name: "Bob Barker" }),
      ],
    });
    renderPage();
    expect(await screen.findByText(/primary contact/i)).toBeInTheDocument();
    expect(screen.getAllByText(/primary contact/i)).toHaveLength(1);
  });

  it("shows amounts in the client's currency, not the workspace's", async () => {
    serve({ engagements: [engagement({ budgetAmount: 250000 })] });
    renderPage();
    expect(await screen.findByText(/€2,500\.00 per month/)).toBeInTheDocument();
    expect(screen.queryByText(/£/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("shows the money that matters per type", async () => {
    serve({
      engagements: [
        engagement({
          id: "e-1",
          name: "Hours",
          budgetAmount: null,
          budgetSeconds: 37.5 * 3600,
        }),
        engagement({
          id: "e-2",
          name: "Build",
          type: "fixed_fee",
          budgetAmount: 1200000,
        }),
        engagement({
          id: "e-3",
          name: "Ongoing",
          type: "time_and_materials",
          defaultBillRate: 9000,
          budgetAmount: 500000,
        }),
      ],
    });
    renderPage();
    expect(await screen.findByText("37.5 hours per month")).toBeInTheDocument();
    expect(screen.getByText("Total fee €12,000.00")).toBeInTheDocument();
    expect(
      screen.getByText("€90.00 per hour · Not-to-exceed €5,000.00"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Time and materials/)).toBeInTheDocument();
  });

  it("labels every engagement status the API has, including Closed", async () => {
    serve({
      engagements: [
        engagement({ id: "e-1", name: "One", status: "draft" }),
        engagement({ id: "e-2", name: "Two", status: "active" }),
        engagement({ id: "e-3", name: "Three", status: "paused" }),
        engagement({ id: "e-4", name: "Four", status: "closed" }),
      ],
    });
    renderPage();
    await screen.findByText("Four");
    for (const label of ["Draft", "Active", "Paused", "Closed"]) {
      expect(screen.getByText(`Retainer · ${label}`)).toBeInTheDocument();
    }
    expect(screen.queryByText(/· closed$/)).not.toBeInTheDocument();
  });

  describe("contract dates west of UTC", () => {
    const originalTz = process.env.TZ;
    beforeEach(() => {
      // Node re-reads TZ on assignment; New York is UTC-5 in January.
      process.env.TZ = "America/New_York";
    });
    afterEach(() => {
      process.env.TZ = originalTz;
    });

    it("shows the calendar date entered, not the day before", async () => {
      // Guard: the pin took effect, so a UTC-midnight instant would shift.
      expect(new Date("2026-01-15T00:00:00Z").getDate()).toBe(14);
      serve({
        engagements: [
          engagement({ startsOn: "2026-01-15", endsOn: "2026-12-31" }),
        ],
      });
      renderPage();
      expect(
        await screen.findByText("Jan 15, 2026 to Dec 31, 2026"),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Jan 14, 2026/)).not.toBeInTheDocument();
    });
  });

  it("offers archive, never delete", async () => {
    serve();
    renderPage(MANAGE);
    expect(
      await screen.findByRole("button", { name: /archive client/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^delete/i }),
    ).not.toBeInTheDocument();
  });

  it("gives a view-only user no write controls", async () => {
    serve({
      contacts: [contact({ name: "Ada Lovelace" })],
      engagements: [engagement({})],
      projects: [project],
    });
    renderPage(["canViewClients"]);
    await screen.findByText("Ada Lovelace");
    await screen.findByText("Support retainer");
    // "Rates for ..." only opens a read-only view of the rates, so it is the
    // one button a view-only user keeps; nothing else may be a button.
    const buttons = screen.queryAllByRole("button");
    expect(
      buttons.filter(
        (b) => !/^rates for /i.test(b.getAttribute("aria-label") ?? ""),
      ),
    ).toEqual([]);
    // The other interactive controls left are the read-only archived toggle and links.
  });

  it("archives the client only after confirming", async () => {
    serve();
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /archive client/i }),
    );
    expect(calls("POST")).toHaveLength(0);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: /archive client/i }),
    );
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    expect(calls("POST")[0][0]).toContain("/clients/c-1/archive");
  });

  it("cancelling the archive confirmation calls nothing", async () => {
    serve();
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /archive client/i }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /cancel/i }));
    expect(calls("POST")).toHaveLength(0);
  });

  it("marks an archived client and hides Archive client", async () => {
    serve({ client: { ...baseClient, isArchived: true } });
    renderPage(MANAGE);
    expect(await screen.findByText("Archived")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /archive client/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /edit client/i }),
    ).toBeInTheDocument();
  });

  describe("an archived client", () => {
    const archived = { ...baseClient, isArchived: true };

    it("offers Restore client and hides the writes the API would refuse", async () => {
      serve({
        client: archived,
        contacts: [contact({ name: "Ada Lovelace" })],
        engagements: [
          engagement({}),
          engagement({ id: "e-9", name: "Old deal", isArchived: true }),
        ],
      });
      renderPage(MANAGE);
      expect(
        await screen.findByRole("button", { name: "Restore client" }),
      ).toBeInTheDocument();
      await screen.findByText("Ada Lovelace");
      await screen.findByText("Old deal");
      expect(screen.getAllByText("Archived").length).toBeGreaterThan(0);
      for (const name of [
        /add contact/i,
        /new engagement/i,
        /^make .* primary/i,
        /^remove /i,
        /^edit (ada|support|old)/i,
        /^archive (support|old)/i,
        /^restore (support|old)/i,
      ]) {
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      }
    });

    it("restores the client", async () => {
      serve({ client: archived });
      const user = userEvent.setup();
      renderPage(MANAGE);
      await user.click(
        await screen.findByRole("button", { name: "Restore client" }),
      );
      await waitFor(() => expect(calls("POST")).toHaveLength(1));
      expect(calls("POST")[0][0]).toContain("/clients/c-1/restore");
      expect(calls("POST")[0][1]).toMatchObject({ credentials: "include" });
    });

    it("offers no restore to a view-only user", async () => {
      serve({ client: archived });
      renderPage(["canViewClients"]);
      expect(await screen.findByText("Archived")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /restore/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("restores an archived engagement of a live client", async () => {
    serve({
      engagements: [
        engagement({ id: "e-9", name: "Old deal", isArchived: true }),
      ],
    });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: "Restore Old deal" }),
    );
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    expect(calls("POST")[0][0]).toContain("/engagements/e-9/restore");
    expect(
      screen.queryByRole("button", { name: "Archive Old deal" }),
    ).not.toBeInTheDocument();
  });

  it("both archive confirmations say the action can be undone", async () => {
    serve({ engagements: [engagement({})] });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /archive client/i }),
    );
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      /you can restore it later/i,
    );
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    await user.click(
      await screen.findByRole("button", { name: "Archive Support retainer" }),
    );
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      /you can restore it later/i,
    );
  });

  it("puts the + icon beside the label on section buttons, not above it", async () => {
    // Button wraps children in a flex-1 span, and preflight makes svg a
    // block: an icon passed as a child stacks above the text. leftIcon
    // renders it as its own flex item, inline with the label.
    serve();
    renderPage(MANAGE);
    for (const name of [/add contact/i, /new engagement/i]) {
      const button = await screen.findByRole("button", { name });
      const icon = button.querySelector("svg");
      expect(icon, String(name)).not.toBeNull();
      const label = within(button).getByText(name);
      expect(label.contains(icon), String(name)).toBe(false);
    }
  });

  it("opens the edit form for the client", async () => {
    serve();
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /edit client/i }),
    );
    expect(await screen.findByDisplayValue("Globex GmbH")).toBeInTheDocument();
  });

  it("shows a refused currency change inline on the currency field", async () => {
    const refusal =
      "This client's engagements have amounts in EUR. Clear those amounts before changing the currency.";
    serve();
    const served = mockFetch.getMockImplementation();
    mockFetch.mockImplementation((url: string, init?: { method?: string }) =>
      init?.method === "PATCH"
        ? jsonResponse({ error: { message: refusal, code: "RES_003" } }, 409)
        : served?.(url, init),
    );
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /edit client/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(dialog).getByLabelText(/^currency/i),
      "JPY",
    );
    await user.click(
      within(dialog).getByRole("button", { name: /save changes/i }),
    );

    const currency = within(dialog).getByLabelText(/^currency/i);
    await waitFor(() => expect(currency).toHaveAccessibleDescription(refusal));
    expect(currency).toBeInvalid();
    expect(within(dialog).getByLabelText(/^name/i)).toBeValid();
  });

  it("opens New engagement with the client's currency", async () => {
    serve();
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /new engagement/i }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/in EUR/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: /fixed fee/i }));
    expect(
      within(dialog).getByLabelText(/total fee \(EUR\)/i),
    ).toBeInTheDocument();
  });

  it("archives an engagement after confirming and marks archived ones", async () => {
    serve({
      engagements: [
        engagement({}),
        engagement({ id: "e-9", name: "Old deal", isArchived: true }),
      ],
    });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await screen.findByText("Old deal");
    expect(screen.getAllByText("Archived").length).toBeGreaterThan(0);
    await user.click(
      await screen.findByRole("button", { name: "Archive Support retainer" }),
    );
    expect(calls("POST")).toHaveLength(0);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: /archive engagement/i }),
    );
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    expect(calls("POST")[0][0]).toContain("/engagements/e-1/archive");
  });

  it("requests archived engagements only behind the toggle", async () => {
    serve({ engagements: [engagement({})] });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Support retainer");
    const urls = () =>
      mockFetch.mock.calls
        .map(([url]) => String(url))
        .filter((u) => u.includes("/engagements"));
    expect(urls().every((u) => !u.includes("includeArchived=true"))).toBe(true);
    await user.click(
      screen.getByRole("switch", { name: /show archived engagements/i }),
    );
    await waitFor(() =>
      expect(urls().some((u) => u.includes("includeArchived=true"))).toBe(true),
    );
  });

  it("adds a contact", async () => {
    serve();
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /add contact/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Grace Hopper");
    await user.type(
      within(dialog).getByLabelText("Email"),
      "grace@globex.test",
    );
    await user.click(
      within(dialog).getByRole("button", { name: /^add contact$/i }),
    );
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    const [url, init] = calls("POST")[0];
    expect(url).toContain("/clients/c-1/contacts");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body)).toMatchObject({
      name: "Grace Hopper",
      email: "grace@globex.test",
    });
  });

  it("shows a server field error on the contact form", async () => {
    serve();
    mockFetch.mockImplementation((url: string, init?: { method?: string }) => {
      if (init?.method === "POST")
        return jsonResponse(
          {
            error: {
              message: "Invalid",
              errors: [{ field: "email", message: "Email already used" }],
            },
          },
          400,
        );
      if (url.includes("/contacts") || url.includes("/projects"))
        return jsonResponse([]);
      if (url.includes("/clients/c-1")) return jsonResponse(baseClient);
      return jsonResponse([]);
    });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: /add contact/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Grace");
    await user.type(within(dialog).getByLabelText("Email"), "g@globex.test");
    await user.click(
      within(dialog).getByRole("button", { name: /^add contact$/i }),
    );
    expect(
      await within(dialog).findByText("Email already used"),
    ).toBeInTheDocument();
  });

  it("makes a contact primary", async () => {
    serve({
      contacts: [
        contact({ id: "k-1", name: "Ada Lovelace", isPrimary: true }),
        contact({ id: "k-2", name: "Bob Barker" }),
      ],
    });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: "Make Bob Barker primary" }),
    );
    await waitFor(() => expect(calls("PATCH")).toHaveLength(1));
    const [url, init] = calls("PATCH")[0];
    expect(url).toContain("/clients/c-1/contacts/k-2");
    expect(JSON.parse(init.body)).toEqual({ isPrimary: true });
  });

  it("removes a contact only after confirming", async () => {
    serve({ contacts: [contact({ id: "k-2", name: "Bob Barker" })] });
    const user = userEvent.setup();
    renderPage(MANAGE);
    await user.click(
      await screen.findByRole("button", { name: "Remove Bob Barker" }),
    );
    expect(calls("DELETE")).toHaveLength(0);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: /remove contact/i }),
    );
    await waitFor(() => expect(calls("DELETE")).toHaveLength(1));
    expect(calls("DELETE")[0][0]).toContain("/clients/c-1/contacts/k-2");
  });

  it("shows an empty state for projects", async () => {
    serve({ projects: [] });
    renderPage();
    expect(
      await screen.findByText("No projects for this client yet"),
    ).toBeInTheDocument();
  });

  it("shows skeletons while loading, not an empty client", () => {
    mockFetch.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getAllByTestId("client-skeleton").length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("heading", { name: "Globex" }),
    ).not.toBeInTheDocument();
  });

  it("shows a clear message for a client that cannot be loaded (404)", async () => {
    serve({ client: { status: 404 } });
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      /client not found|could not|couldn't|try again/i,
    );
    expect(
      screen.queryByRole("heading", { name: "Globex" }),
    ).not.toBeInTheDocument();
  });

  it("a failed section does not take the others down", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes("/projects"))
        return jsonResponse({ error: { message: "boom" } }, 500);
      if (url.includes("/contacts")) return jsonResponse([contact({})]);
      if (url.includes("/clients/c-1")) return jsonResponse(baseClient);
      return jsonResponse([]);
    });
    renderPage();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /retry loading projects/i }),
    ).toBeInTheDocument();
  });
});
