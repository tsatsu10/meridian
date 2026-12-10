import type {
  CreateEngagementInput,
  EngagementDto,
  EngagementListOptions,
  UpdateEngagementInput,
} from "@/fetchers/clients/types";
import { apiRequest, buildQuery } from "@/lib/api-request";

export function getEngagements(
  workspaceId: string,
  options: EngagementListOptions = {},
) {
  return apiRequest<EngagementDto[]>(
    `/engagements${buildQuery({
      workspaceId,
      clientId: options.clientId,
      includeArchived: options.includeArchived,
    })}`,
  );
}

export function getEngagement(engagementId: string) {
  return apiRequest<EngagementDto>(
    `/engagements/${encodeURIComponent(engagementId)}`,
  );
}

export function createEngagement(
  workspaceId: string,
  input: CreateEngagementInput,
) {
  return apiRequest<EngagementDto>("/engagements", {
    method: "POST",
    body: { ...input, workspaceId },
  });
}

export function updateEngagement(
  engagementId: string,
  patch: UpdateEngagementInput,
) {
  return apiRequest<EngagementDto>(
    `/engagements/${encodeURIComponent(engagementId)}`,
    {
      method: "PATCH",
      body: patch,
    },
  );
}

export function archiveEngagement(engagementId: string) {
  return apiRequest<EngagementDto>(
    `/engagements/${encodeURIComponent(engagementId)}/archive`,
    {
      method: "POST",
    },
  );
}

export function restoreEngagement(engagementId: string) {
  return apiRequest<EngagementDto>(
    `/engagements/${encodeURIComponent(engagementId)}/restore`,
    {
      method: "POST",
    },
  );
}
