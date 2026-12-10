import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import useGetClientProjects from "@/hooks/queries/clients/use-get-client-projects";
import { userMessage } from "@/lib/user-message";

export function ClientProjectsSection({
  workspaceId,
  clientId,
}: {
  workspaceId: string;
  clientId: string;
}) {
  const headingId = useId();
  const {
    data: projects,
    isPending,
    isError,
    error,
    refetch,
  } = useGetClientProjects(workspaceId, clientId);

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-lg font-semibold">
        Projects
      </h2>
      {isPending ? (
        <output aria-label="Loading projects" className="block space-y-2">
          {[0, 1].map((n) => (
            <Skeleton
              key={n}
              data-testid="project-skeleton"
              className="h-12 w-full"
            />
          ))}
        </output>
      ) : isError ? (
        <div role="alert" className="space-y-2">
          <p>{userMessage(error, "load projects")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry loading projects
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <p className="text-muted-foreground">No projects for this client yet</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {projects.map((project) => (
            <li key={project.id} className="p-3">
              <Link
                to="/dashboard/workspace/$workspaceId/project/$projectId/board"
                params={{ workspaceId, projectId: project.id }}
                className="font-medium underline-offset-4 hover:underline focus-visible:underline"
              >
                {project.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                Engagement: {project.engagementName}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default ClientProjectsSection;
