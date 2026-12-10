import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useWorkspaceStore from "@/store/workspace";
import { LogTimeForm } from "../log-time-form";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

const PROJECTS = [
  { id: "p-acme", name: "ACME Rebuild", engagementId: "eng-1" },
  { id: "p-internal", name: "Internal Tooling", engagementId: null },
];

let contextResponse: () => Promise<unknown>;
let logResponse: { status: number; body: unknown };

const res = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const urlOf = (i: unknown) => (typeof i === "string" ? i : String(i));

function wrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  mockFetch.mockReset();
  logResponse = { status: 201, body: { id: "te-9" } };
  contextResponse = async () =>
    res({ timezone: "UTC", plausibleDaySeconds: 43200 });
  useWorkspaceStore.setState({
    workspace: { id: "ws-1", name: "Acme" } as never,
  });
  mockFetch.mockImplementation(async (input: unknown) => {
    const url = urlOf(input);
    if (url.includes("/time-entry/log")) {
      return res(logResponse.body, logResponse.status);
    }
    if (url.includes("/time-entry/context")) return contextResponse();
    if (url.includes("/task/tasks/")) {
      return res({
        columns: [{ id: "todo", tasks: [{ id: "t-1", title: "Wireframes" }] }],
      });
    }
    if (url.includes("/project"))
      return res({ projects: PROJECTS, pagination: {} });
    return res({}, 404);
  });
});

async function waitForProjects() {
  await waitFor(() =>
    expect(
      screen.getByRole("option", { name: "Internal Tooling" }),
    ).toBeInTheDocument(),
  );
}

describe("LogTimeForm", () => {
  it("says why an internal entry cannot be billable", async () => {
    render(<LogTimeForm projectId="p-internal" />, { wrapper: wrapper() });
    await waitForProjects();
    expect(
      await screen.findByText(/internal project — no client to bill/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /billable/i })).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: /billable/i }),
    ).not.toBeChecked();
  });

  it("defaults billable on for a project with an engagement", async () => {
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    const box = screen.getByRole("checkbox", { name: /billable/i });
    await waitFor(() => expect(box).toBeChecked());
    expect(box).toBeEnabled();
  });

  it("logs hours as whole seconds on the chosen day, with the task", async () => {
    const user = userEvent.setup();
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Wireframes" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText(/^task/i), "Wireframes");
    await user.type(screen.getByLabelText(/^duration/i), "2.5");
    await user.clear(screen.getByLabelText(/^date/i));
    await user.type(screen.getByLabelText(/^date/i), "2026-03-09");
    await user.type(screen.getByLabelText(/what did you work on/i), "Specs");
    await user.click(screen.getByRole("button", { name: /log time/i }));

    await waitFor(() => {
      const call = mockFetch.mock.calls.find((c) =>
        urlOf(c[0]).includes("/time-entry/log"),
      );
      expect(JSON.parse(call?.[1].body)).toEqual({
        projectId: "p-acme",
        taskId: "t-1",
        durationSeconds: 9000,
        on: "2026-03-09",
        description: "Specs",
        isBillable: true,
      });
    });
    expect(await screen.findByText(/logged 2\.5h/i)).toBeInTheDocument();
  });

  it("accepts h:mm", async () => {
    const user = userEvent.setup();
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    await user.type(screen.getByLabelText(/^duration/i), "2:30");
    await user.click(screen.getByRole("button", { name: /log time/i }));
    await waitFor(() => {
      const call = mockFetch.mock.calls.find((c) =>
        urlOf(c[0]).includes("/time-entry/log"),
      );
      expect(JSON.parse(call?.[1].body).durationSeconds).toBe(9000);
    });
  });

  it("rejects an unreadable duration without calling the API", async () => {
    const user = userEvent.setup();
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    await user.type(screen.getByLabelText(/^duration/i), "lots");
    await user.click(screen.getByRole("button", { name: /log time/i }));
    expect(await screen.findByText(/enter hours like/i)).toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some((c) => urlOf(c[0]).includes("/time-entry/log")),
    ).toBe(false);
  });

  it("shows server field errors next to the field", async () => {
    logResponse = {
      status: 400,
      body: {
        error: {
          message: "Validation failed",
          code: "VAL_001",
          errors: [
            { field: "durationSeconds", message: "Cannot exceed 24 hours" },
          ],
        },
      },
    };
    const user = userEvent.setup();
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    await user.type(screen.getByLabelText(/^duration/i), "2");
    await user.click(screen.getByRole("button", { name: /log time/i }));
    expect(
      await screen.findByText("Cannot exceed 24 hours"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^duration/i)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("keeps date and submit disabled until the workspace timezone is known", async () => {
    contextResponse = () => new Promise(() => {});
    const user = userEvent.setup();
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    await user.type(screen.getByLabelText(/^duration/i), "2");
    expect(screen.getByLabelText(/^date/i)).toBeDisabled();
    expect(screen.getByLabelText(/^date/i)).toHaveValue("");
    expect(screen.getByRole("button", { name: /log time/i })).toBeDisabled();
    expect(
      screen.getByText(/loading the workspace timezone/i),
    ).toBeInTheDocument();
  });

  it("says so, and still will not submit, when the timezone fails to load", async () => {
    contextResponse = async () =>
      res({ error: { message: "Workspace not found" } }, 404);
    render(<LogTimeForm projectId="p-acme" />, { wrapper: wrapper() });
    await waitForProjects();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /workspace timezone/i,
    );
    expect(screen.getByRole("button", { name: /log time/i })).toBeDisabled();
    expect(screen.getByLabelText(/^date/i)).toBeDisabled();
  });
});
