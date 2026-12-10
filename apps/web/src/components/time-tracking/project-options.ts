import useGetProjects from "@/hooks/queries/project/use-get-projects";
import useGetTasks from "@/hooks/queries/task/use-get-tasks";
import useWorkspaceStore from "@/store/workspace";

export type ProjectOption = {
  id: string;
  name: string;
  /** Null/absent for an internal project (nothing to bill). */
  engagementId?: string | null;
};

export type TaskOption = { id: string; title: string };

function toProjectOptions(data: unknown): ProjectOption[] {
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && "projects" in data
      ? (data as { projects: unknown }).projects
      : [];
  if (!Array.isArray(list)) return [];
  return list.filter(
    (p): p is ProjectOption =>
      !!p && typeof p.id === "string" && typeof p.name === "string",
  );
}

function toTaskOptions(data: unknown): TaskOption[] {
  const columns = (data as { columns?: unknown } | null | undefined)?.columns;
  if (!Array.isArray(columns)) return [];
  const out: TaskOption[] = [];
  for (const column of columns) {
    const tasks = (column as { tasks?: unknown } | null)?.tasks;
    if (!Array.isArray(tasks)) continue;
    for (const t of tasks) {
      if (t && typeof t.id === "string" && typeof t.title === "string") {
        out.push({ id: t.id, title: t.title });
      }
    }
  }
  return out;
}

/** The workspace's active projects, as picker options. */
export function useProjectOptions() {
  const workspaceId = useWorkspaceStore((s) => s.workspace?.id) ?? "";
  const query = useGetProjects({ workspaceId, includeArchived: false });
  return { projects: toProjectOptions(query.data), query };
}

/** Tasks of one project, as picker options. Empty until a project is chosen. */
export function useProjectTaskOptions(projectId: string) {
  const query = useGetTasks(projectId);
  return { tasks: projectId ? toTaskOptions(query.data) : [], query };
}
