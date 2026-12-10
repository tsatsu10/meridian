/**
 * Tests for the real TimeTracker component.
 *
 * This file used to define its own inline `TimeTracker` and test that mock, so
 * it never exercised a real component. Edit/delete/manual entry from that file
 * are out of scope here (manual entry is Task 10; there is no edit/delete API).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useWorkspaceStore from "@/store/workspace";
import { TimeTracker } from "../time-tracker";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

const PROJECTS = [
  { id: "p-acme", name: "ACME Rebuild" },
  { id: "p-globex", name: "Globex Audit" },
];

type Running = {
  id: string;
  projectId: string;
  startTime: string;
  project: { id: string; name: string };
} | null;

let running: Running;
let startError: { status: number; message: string } | null;

function res(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body };
}

function urlOf(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return (input as Request).url;
}

function installFetch() {
  mockFetch.mockImplementation(async (input: unknown, init?: RequestInit) => {
    const url = urlOf(input);
    const method = init?.method ?? "GET";
    if (url.includes("/time-entry/running")) return res(running);
    if (url.includes("/time-entry/start")) {
      if (startError) {
        return res(
          { error: { message: startError.message } },
          startError.status,
        );
      }
      const body = JSON.parse(String(init?.body));
      const project = PROJECTS.find((p) => p.id === body.projectId);
      running = {
        id: "te-2",
        projectId: body.projectId,
        startTime: new Date().toISOString(),
        project: project as { id: string; name: string },
      };
      return res(running, 201);
    }
    if (url.includes("/time-entry/stop") && method === "POST") {
      running = null;
      return res({ id: "te-1" });
    }
    if (url.includes("/task/tasks/")) {
      return res({
        columns: [{ id: "todo", tasks: [{ id: "t-1", title: "Wireframes" }] }],
      });
    }
    if (url.includes("/project")) {
      return res({ projects: PROJECTS, pagination: {} });
    }
    return res({}, 404);
  });
}

function withClient() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return wrapper;
}

function runningOn(projectName: string, secondsAgo = 0): Running {
  return {
    id: "te-1",
    projectId: "p-acme",
    startTime: new Date(Date.now() - secondsAgo * 1000).toISOString(),
    project: { id: "p-acme", name: projectName },
  };
}

async function pickProject(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const select = await screen.findByLabelText(/^project$/i);
  await waitFor(() =>
    expect(
      screen.getByRole("option", { name }) as HTMLOptionElement,
    ).toBeInTheDocument(),
  );
  await user.selectOptions(select, name);
}

beforeEach(() => {
  mockFetch.mockReset();
  running = null;
  startError = null;
  useWorkspaceStore.setState({
    workspace: { id: "ws-1", name: "Acme" } as never,
  });
  installFetch();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TimeTracker", () => {
  it("requires a project before it will start", async () => {
    render(<TimeTracker />, { wrapper: withClient() });
    const start = await screen.findByRole("button", { name: /start/i });
    expect(start).toBeDisabled();
  });

  it("starts the chosen project with the description", async () => {
    const user = userEvent.setup();
    render(<TimeTracker />, { wrapper: withClient() });
    await pickProject(user, "ACME Rebuild");
    await user.type(
      screen.getByLabelText(/what are you working on/i),
      "Wireframes",
    );
    await user.click(screen.getByRole("button", { name: /start/i }));

    await waitFor(() =>
      expect(
        screen.getByText("ACME Rebuild", { selector: "strong" }),
      ).toBeInTheDocument(),
    );
    const call = mockFetch.mock.calls.find((c) =>
      urlOf(c[0]).includes("/time-entry/start"),
    );
    expect(JSON.parse(call?.[1].body)).toEqual({
      projectId: "p-acme",
      description: "Wireframes",
    });
    expect(screen.getByRole("status")).toHaveTextContent(/timer started/i);
  });

  it("starts against a task of the chosen project", async () => {
    const user = userEvent.setup();
    render(<TimeTracker />, { wrapper: withClient() });
    await pickProject(user, "ACME Rebuild");
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Wireframes" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText(/^task/i), "Wireframes");
    await user.click(screen.getByRole("button", { name: /start/i }));
    await waitFor(() => {
      const call = mockFetch.mock.calls.find((c) =>
        urlOf(c[0]).includes("/time-entry/start"),
      );
      expect(JSON.parse(call?.[1].body)).toEqual({
        projectId: "p-acme",
        taskId: "t-1",
      });
    });
  });

  it("says which project is running, not just that something is", async () => {
    running = runningOn("ACME Rebuild", 725);
    render(<TimeTracker />, { wrapper: withClient() });
    expect(
      await screen.findByText("ACME Rebuild", { selector: "strong" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/running on/i)).toBeInTheDocument();
  });

  it("shows elapsed time that keeps counting, from the server's start time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    running = runningOn("ACME Rebuild", 725); // 00:12:05
    render(<TimeTracker />, { wrapper: withClient() });
    expect(await screen.findByText(/00:12:0[5-9]/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByText(/00:12:(1\d)/)).toBeInTheDocument();
  });

  it("keeps counting across a remount rather than resetting", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    running = runningOn("ACME Rebuild", 3600); // 01:00:00
    const wrapper = withClient();
    const first = render(<TimeTracker />, { wrapper });
    expect(await screen.findByText(/01:00:0\d/)).toBeInTheDocument();
    first.unmount();
    render(<TimeTracker />, { wrapper });
    expect(await screen.findByText(/01:00:\d\d/)).toBeInTheDocument();
    expect(screen.queryByText(/^00:00:0\d$/)).not.toBeInTheDocument();
  });

  it("does not put the ticking clock in a live region", async () => {
    running = runningOn("ACME Rebuild", 10);
    render(<TimeTracker />, { wrapper: withClient() });
    const clock = await screen.findByText(/00:00:\d\d/);
    expect(
      clock.closest("[aria-live], [role=status], [role=alert]"),
    ).toBeNull();
  });

  it("warns before switching projects mid-timer, and starts only on confirm", async () => {
    const user = userEvent.setup();
    running = runningOn("ACME Rebuild", 60);
    render(<TimeTracker />, { wrapper: withClient() });
    await screen.findByText("ACME Rebuild", { selector: "strong" });
    await pickProject(user, "Globex Audit");
    await user.click(screen.getByRole("button", { name: /^start/i }));

    expect(
      screen.getByText(/stop the timer running on ACME Rebuild/i),
    ).toBeInTheDocument();
    const started = () =>
      mockFetch.mock.calls.some((c) =>
        urlOf(c[0]).includes("/time-entry/start"),
      );
    expect(started()).toBe(false);

    await user.click(screen.getByRole("button", { name: /^switch/i }));
    await waitFor(() => expect(started()).toBe(true));
    await waitFor(() =>
      expect(
        screen.getByText("Globex Audit", { selector: "strong" }),
      ).toBeInTheDocument(),
    );
  });

  it("cancelling the switch leaves the timer alone", async () => {
    const user = userEvent.setup();
    running = runningOn("ACME Rebuild", 60);
    render(<TimeTracker />, { wrapper: withClient() });
    await screen.findByText("ACME Rebuild", { selector: "strong" });
    await pickProject(user, "Globex Audit");
    await user.click(screen.getByRole("button", { name: /^start/i }));
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(
      screen.queryByText(/stop the timer running on/i),
    ).not.toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some((c) =>
        urlOf(c[0]).includes("/time-entry/start"),
      ),
    ).toBe(false);
  });

  it("stops the timer and shows the stopped state", async () => {
    const user = userEvent.setup();
    running = runningOn("ACME Rebuild", 60);
    render(<TimeTracker />, { wrapper: withClient() });
    await screen.findByText("ACME Rebuild", { selector: "strong" });
    await user.click(screen.getByRole("button", { name: /^stop/i }));
    await waitFor(() =>
      expect(screen.getByText(/no timer running/i)).toBeInTheDocument(),
    );
    expect(screen.getByRole("status")).toHaveTextContent(/timer stopped/i);
  });

  it("shows a start error through userMessage", async () => {
    const user = userEvent.setup();
    startError = {
      status: 403,
      message: "You cannot track time on this project",
    };
    render(<TimeTracker />, { wrapper: withClient() });
    await pickProject(user, "ACME Rebuild");
    await user.click(screen.getByRole("button", { name: /start/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/start the timer/i);
    expect(alert).toHaveTextContent(/cannot track time on this project/i);
    expect(alert).not.toHaveTextContent(/^Failed to/);
  });

  it("compact variant still names the project and can stop", async () => {
    running = runningOn("ACME Rebuild", 30);
    render(<TimeTracker variant="compact" />, { wrapper: withClient() });
    expect(
      await screen.findByText("ACME Rebuild", { selector: "strong" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^stop/i })).toBeInTheDocument();
  });

  it("never shows a cost rate", async () => {
    running = { ...runningOn("ACME Rebuild", 30), costRate: 4200 } as never;
    render(<TimeTracker />, { wrapper: withClient() });
    await screen.findByText("ACME Rebuild", { selector: "strong" });
    expect(screen.queryByText(/cost/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/4200|42\.00/)).not.toBeInTheDocument();
  });
});
