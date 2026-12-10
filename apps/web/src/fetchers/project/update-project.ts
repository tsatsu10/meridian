import { errorFromResponseText } from "@/lib/api-request";
import { looseClient } from "@/lib/rpc-client";

// The generated AppType is missing project[":id"], so type the request locally
export type UpdateProjectRequest = {
  id: string;
  name: string;
  icon?: string | null;
  slug: string;
  description?: string | null;
  /** Omit to leave the link alone; null detaches the project (Internal). */
  engagementId?: string | null;
};

async function updateProject({
  id,
  name,
  icon,
  slug,
  description,
  engagementId,
}: UpdateProjectRequest) {
  const response = await looseClient.project[":id"].$put({
    param: { id },
    json: {
      name,
      icon,
      slug,
      description,
      ...(engagementId !== undefined ? { engagementId } : {}),
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw errorFromResponseText(response.status, error);
  }

  const data = await response.json();

  return data;
}

export default updateProject;
