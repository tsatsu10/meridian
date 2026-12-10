import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import useWorkspaceStore from "@/store/workspace";

let granted = false;
vi.mock("@/lib/permissions", () => ({
  useOptionalRBACAuth: () => ({ hasPermission: () => granted }),
}));

import { GlobalTimer } from "../global-timer";

global.fetch = vi.fn();
const mockFetch = global.fetch as unknown as ReturnType<typeof vi.fn>;

function renderTimer() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <GlobalTimer />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockImplementation(async (input: unknown) => ({
    ok: true,
    status: 200,
    json: async () =>
      String(input).includes("/running")
        ? {
            id: "te-1",
            projectId: "p1",
            startTime: new Date().toISOString(),
            project: { id: "p1", name: "ACME Rebuild" },
          }
        : { projects: [], pagination: {} },
  }));
  useWorkspaceStore.setState({
    workspace: { id: "ws-1", name: "Acme" } as never,
  });
});

describe("GlobalTimer", () => {
  it("shows the running timer for someone who can track time", async () => {
    granted = true;
    renderTimer();
    expect(await screen.findByText("ACME Rebuild")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /stop timer/i }),
    ).toBeInTheDocument();
  });

  it("renders nothing, and asks for nothing, without canTrackTime", () => {
    granted = false;
    const { container } = renderTimer();
    expect(container).toBeEmptyDOMElement();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
