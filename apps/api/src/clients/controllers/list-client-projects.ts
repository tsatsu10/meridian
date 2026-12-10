import { and, asc, eq } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import {
  type Client,
  engagementTable,
  projectTable,
} from "../../database/schema";

/**
 * Every live project attached to one of `client`'s engagements, so a client's
 * work reads on one screen. Scoped in one WHERE: the engagement must belong to
 * this client AND the project to the client's workspace. Internal projects
 * (no engagement) can never match the inner join.
 */
export default async function listClientProjects(client: Client) {
  return getDatabase()
    .select({
      id: projectTable.id,
      name: projectTable.name,
      slug: projectTable.slug,
      icon: projectTable.icon,
      status: projectTable.status,
      priority: projectTable.priority,
      dueDate: projectTable.dueDate,
      engagementId: engagementTable.id,
      engagementName: engagementTable.name,
    })
    .from(projectTable)
    .innerJoin(
      engagementTable,
      eq(engagementTable.id, projectTable.engagementId),
    )
    .where(
      and(
        eq(engagementTable.clientId, client.id),
        eq(projectTable.workspaceId, client.workspaceId),
        eq(projectTable.isArchived, false),
      ),
    )
    .orderBy(asc(projectTable.name), asc(projectTable.id));
}
