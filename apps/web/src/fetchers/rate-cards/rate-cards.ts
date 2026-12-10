import { apiRequest, buildQuery } from "@/lib/api-request";
import type {
  CreateRateCardInput,
  RateCardDto,
  SupersedeRateCardInput,
} from "./types";

export function getRateCards(workspaceId: string, engagementId?: string) {
  return apiRequest<RateCardDto[]>(
    `/rate-cards${buildQuery({ workspaceId, engagementId })}`,
  );
}

export function createRateCard(input: CreateRateCardInput) {
  return apiRequest<RateCardDto>("/rate-cards", {
    method: "POST",
    body: input,
  });
}

/** Never edits in place: the API answers with a NEW card that supersedes this one. */
export function supersedeRateCard(
  rateCardId: string,
  patch: SupersedeRateCardInput,
) {
  return apiRequest<RateCardDto>(
    `/rate-cards/${encodeURIComponent(rateCardId)}`,
    { method: "PATCH", body: patch },
  );
}
