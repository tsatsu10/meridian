import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { invalidateWorkspaceProjectSurface } from "../invalidate-workspace-project-surface";

describe("invalidateWorkspaceProjectSurface", () => {
  it("also invalidates the workspace's clients subtree (client detail Projects)", () => {
    const queryClient = new QueryClient();
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    invalidateWorkspaceProjectSurface(queryClient, "ws-1");
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      "clients",
      "ws-1",
    ]);
  });

  it("marks a cached client-projects list stale, and leaves other workspaces alone", () => {
    const queryClient = new QueryClient();
    const mine = ["clients", "ws-1", "c-1", "projects"];
    const theirs = ["clients", "ws-2", "c-9", "projects"];
    queryClient.setQueryData(mine, []);
    queryClient.setQueryData(theirs, []);
    invalidateWorkspaceProjectSurface(queryClient, "ws-1");
    expect(queryClient.getQueryState(mine)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(theirs)?.isInvalidated).toBe(false);
  });
});
