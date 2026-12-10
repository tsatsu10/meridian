import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let grantedPermissions: string[] = [];
// Hook results must be referentially stable across renders, or the page's
// store-sync effects loop. Tests set the saved link, then call useProject().
let projectQuery: { data: Record<string, unknown>; isLoading: boolean };
let tasksQuery: { data: Record<string, unknown>; isLoading: boolean };

vi.mock("@/lib/permissions", () => ({
  useRBACAuth: () => ({
    hasPermission: (key: string) => grantedPermissions.includes(key),
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    ...options,
    useParams: () => ({ projectId: "p1", workspaceId: "ws-1" }),
  }),
  useNavigate: () => vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useWorkspacePermission", () => ({
  useWorkspacePermission: () => ({ isOwner: true }),
}));

vi.mock("@/components/performance/lazy-dashboard-layout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/dashboard/universal-header", () => ({
  default: () => null,
}));
vi.mock("@/components/page-title", () => ({ default: () => null }));
vi.mock("@/components/project/tasks-import-export", () => ({
  TasksImportExport: () => null,
}));
vi.mock("@/lib/api/project-teams-server", () => ({
  TeamsAPI: { getProjectTeams: vi.fn().mockResolvedValue([]) },
}));
vi.mock("@/hooks/queries/workspace-users/use-get-workspace-users", () => ({
  default: () => ({ data: [] }),
}));

const projectRow = {
  id: "p1",
  name: "Website",
  slug: "website",
  icon: "Layout",
  description: "Rebuild",
  workspaceId: "ws-1",
};
vi.mock("@/hooks/queries/project/use-get-project", () => ({
  default: () => projectQuery,
}));
vi.mock("@/hooks/queries/task/use-get-tasks", () => ({
  default: () => tasksQuery,
}));

function saveLink(engagementId: string | null) {
  projectQuery = {
    data: { ...projectRow, engagementId },
    isLoading: false,
  };
  tasksQuery = { data: projectRow, isLoading: false };
}

import { ProjectSettings } from "../workspace/$workspaceId/project/$projectId/settings";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

const ENGAGEMENTS = [
  {
    id: "eng-1",
    clientId: "c-1",
    clientName: "Acme",
    name: "Website retainer",
    status: "active",
    isArchived: false,
  },
  {
    id: "eng-2",
    clientId: "c-1",
    clientName: "Acme",
    name: "Audit",
    status: "active",
    isArchived: false,
  },
];

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

type FetchInit = { method?: string; body?: string };

function putCalls() {
  return mockFetch.mock.calls.filter(
    ([, init]) => (init as FetchInit | undefined)?.method === "PUT",
  );
}

function putBody(): Record<string, unknown> {
  const [, init] = putCalls()[0];
  return JSON.parse((init as FetchInit).body as string);
}

function answerWith(putResponse: {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}) {
  mockFetch.mockImplementation(async (input: unknown, init?: FetchInit) => {
    const url = String((input as { url?: string }).url ?? input);
    if (init?.method === "PUT") return putResponse;
    return {
      ok: true,
      status: 200,
      json: async () => (url.includes("/engagements") ? ENGAGEMENTS : {}),
    };
  });
}

const okPut = {
  ok: true,
  status: 200,
  json: async () => ({ id: "p1" }),
};

beforeEach(() => {
  mockFetch.mockReset();
  grantedPermissions = ["canViewClients"];
  saveLink(null);
});

describe("project settings engagement picker", () => {
  it("pre-fills from the project, and shows null as Internal", async () => {
    saveLink("eng-2");
    answerWith(okPut);
    const { unmount } = render(<ProjectSettings />, { wrapper });
    const picker = await screen.findByRole("combobox", {
      name: /client engagement/i,
    });
    await waitFor(() => expect(picker).toHaveValue("eng-2"));
    unmount();

    saveLink(null);
    render(<ProjectSettings />, { wrapper });
    const internal = await screen.findByRole("option", {
      name: /internal — no client/i,
    });
    expect(internal).toHaveProperty("selected", true);
  });

  it("does not send engagementId when it is unchanged", async () => {
    const user = userEvent.setup();
    saveLink("eng-2");
    answerWith(okPut);
    render(<ProjectSettings />, { wrapper });
    await screen.findByRole("option", { name: "Audit" });

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(putCalls()).toHaveLength(1));
    expect(putBody()).not.toHaveProperty("engagementId");
  });

  it("sends the new id when it changed", async () => {
    const user = userEvent.setup();
    saveLink(null);
    answerWith(okPut);
    render(<ProjectSettings />, { wrapper });
    await screen.findByRole("option", { name: "Website retainer" });
    await user.selectOptions(
      screen.getByRole("combobox", { name: /client engagement/i }),
      "eng-1",
    );

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(putCalls()).toHaveLength(1));
    expect(putBody()).toHaveProperty("engagementId", "eng-1");
  });

  it("sends null when detached to Internal", async () => {
    const user = userEvent.setup();
    saveLink("eng-1");
    answerWith(okPut);
    render(<ProjectSettings />, { wrapper });
    await screen.findByRole("option", { name: "Website retainer" });
    await user.selectOptions(
      screen.getByRole("combobox", { name: /client engagement/i }),
      screen.getByRole("option", { name: /internal — no client/i }),
    );

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(putCalls()).toHaveLength(1));
    expect(putBody()).toHaveProperty("engagementId", null);
  });

  it("shows a 400 on engagementId inline under the picker", async () => {
    const user = userEvent.setup();
    saveLink(null);
    answerWith({
      ok: false,
      status: 400,
      json: async () => ({}),
      text: async () =>
        JSON.stringify({
          error: {
            message: "Invalid",
            code: "VAL_001",
            errors: [
              { field: "engagementId", message: "That engagement is closed." },
            ],
          },
        }),
    });
    render(<ProjectSettings />, { wrapper });
    await screen.findByRole("option", { name: "Website retainer" });
    await user.selectOptions(
      screen.getByRole("combobox", { name: /client engagement/i }),
      "eng-1",
    );
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    const alert = await screen.findByText("That engagement is closed.");
    expect(alert).toHaveAttribute("role", "alert");
    expect(
      screen.getByRole("combobox", { name: /client engagement/i }),
    ).toHaveAccessibleDescription(/that engagement is closed/i);
  });

  it("without canViewClients: linked project shows read-only link, no engagements request", async () => {
    grantedPermissions = [];
    saveLink("eng-1");
    answerWith(okPut);
    render(<ProjectSettings />, { wrapper });
    const linked = await screen.findByRole("option", {
      name: "Linked to an engagement",
    });
    expect(linked).toHaveProperty("selected", true);
    expect(
      mockFetch.mock.calls.some(([url]) =>
        String(url).includes("/engagements"),
      ),
    ).toBe(false);
  });

  // Last: the page reads the project store, which an earlier render fills.
  it("a save invalidates the clients subtree, so the client's Projects list is fresh", async () => {
    const user = userEvent.setup();
    saveLink(null);
    answerWith(okPut);
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const clientProjects = ["clients", "ws-1", "c-1", "projects"];
    queryClient.setQueryData(clientProjects, []);
    render(<ProjectSettings />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    });
    await screen.findByRole("option", { name: "Website retainer" });
    await user.selectOptions(
      screen.getByRole("combobox", { name: /client engagement/i }),
      "eng-1",
    );
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(queryClient.getQueryState(clientProjects)?.isInvalidated).toBe(
        true,
      ),
    );
  });
});
