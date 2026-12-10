import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TimeEntryWithProject } from "@/fetchers/time-entry/types";
import { formatEntryDuration, TimeEntryList } from "../time-entry-list";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function entry(over: Partial<TimeEntryWithProject>): TimeEntryWithProject {
  return {
    id: "e",
    taskId: null,
    projectId: "p1",
    userId: "u1",
    description: null,
    startTime: "2026-03-09T10:00:00Z",
    endTime: "2026-03-09T11:00:00Z",
    durationSeconds: 3600,
    isActive: false,
    isBillable: true,
    billRate: null,
    invoiceId: null,
    billedAt: null,
    source: "manual",
    approvalState: "none",
    lockedAt: null,
    needsReview: false,
    createdAt: "2026-03-09T10:00:00Z",
    updatedAt: null,
    project: { id: "p1", name: "ACME Rebuild" },
    ...over,
  };
}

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
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({}),
  });
});

describe("TimeEntryList", () => {
  it("groups entries by the workspace day, not the browser's", () => {
    // 02:30Z on the 10th is still the 9th in Los Angeles.
    render(
      <TimeEntryList
        timezone="America/Los_Angeles"
        entries={[
          entry({ id: "a", startTime: "2026-03-10T02:30:00Z" }),
          entry({ id: "b", startTime: "2026-03-09T20:00:00Z" }),
          entry({ id: "c", startTime: "2026-03-10T20:00:00Z" }),
        ]}
      />,
      { wrapper: wrapper() },
    );
    const groups = screen.getAllByRole("region");
    expect(groups).toHaveLength(2);
    expect(within(groups[0]).getByRole("heading")).toHaveTextContent(/Mar 10/);
    expect(within(groups[1]).getByRole("heading")).toHaveTextContent(/Mar 9/);
    expect(within(groups[1]).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows a day total in hours, not seconds", async () => {
    render(
      <TimeEntryList
        timezone="UTC"
        entries={[
          entry({ id: "a", durationSeconds: 4 * 3600 }),
          entry({ id: "b", durationSeconds: 2.5 * 3600 }),
        ]}
      />,
      { wrapper: wrapper() },
    );
    expect(await screen.findByText("6.5h")).toBeInTheDocument();
  });

  it("marks billable entries distinctly from internal ones, in text", () => {
    render(
      <TimeEntryList
        timezone="UTC"
        entries={[
          entry({ id: "a", isBillable: true }),
          entry({ id: "b", isBillable: false, source: "timer" }),
        ]}
      />,
      { wrapper: wrapper() },
    );
    expect(screen.getByText("Billable")).toBeInTheDocument();
    expect(screen.getByText("Non-billable")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText("Timer")).toBeInTheDocument();
  });

  it("shows a running entry as running", () => {
    render(
      <TimeEntryList
        timezone="UTC"
        entries={[entry({ isActive: true, endTime: null, durationSeconds: 0 })]}
      />,
      { wrapper: wrapper() },
    );
    expect(screen.getByText(/running/i)).toBeInTheDocument();
  });

  it("flags an entry needing review and confirms it", async () => {
    const user = userEvent.setup();
    render(
      <TimeEntryList
        timezone="UTC"
        entries={[entry({ id: "te-7", needsReview: true })]}
      />,
      { wrapper: wrapper() },
    );
    expect(
      screen.getByText(/needs review — ran longer than a working day/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /confirm/i }));
    await waitFor(() =>
      expect(
        mockFetch.mock.calls.some((c) =>
          String(c[0]).includes("/time-entry/te-7/confirm"),
        ),
      ).toBe(true),
    );
  });

  it("never renders a cost rate", () => {
    render(
      <TimeEntryList timezone="UTC" entries={[entry({ costRate: 987654 })]} />,
      { wrapper: wrapper() },
    );
    expect(document.body.textContent).not.toMatch(/987654|9876\.54/);
  });

  it("does not invite an action it cannot complete", () => {
    render(<TimeEntryList timezone="UTC" entries={[]} canLog={false} />, {
      wrapper: wrapper(),
    });
    expect(screen.queryByText(/log your first hour/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("invites the first entry when allowed", () => {
    render(<TimeEntryList timezone="UTC" entries={[]} canLog />, {
      wrapper: wrapper(),
    });
    expect(screen.getByText(/log your first hour/i)).toBeInTheDocument();
  });
});

describe("formatEntryDuration", () => {
  it.each([
    [59, "1m"],
    [3540, "59m"],
    [3570, "1h"],
    [3599, "1h"],
    [3600, "1h"],
    [5400, "1h 30m"],
    [7170, "2h"],
    [7199, "2h"],
  ])("formats %is as %s, never 60m", (seconds, expected) => {
    expect(formatEntryDuration(seconds)).toBe(expected);
  });
});
