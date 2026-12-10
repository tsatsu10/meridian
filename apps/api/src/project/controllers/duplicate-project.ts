import { assertEngagementAttachable } from "../../engagements/lib/assert-attachable";
import { ForbiddenError, ValidationError } from "../../utils/errors";
import logger from "../../utils/logger";
import getProject from "./get-project";
import createProject from "./create-project";

const ENDED_NOTICE =
  "The original's engagement has ended, so this copy is Internal (not billed to a client).";
const NO_ACCESS_NOTICE =
  "You can't see clients in this workspace, so this copy is Internal (not billed to a client).";

/**
 * The engagement a copy should keep. The source's link carries over unless
 * the attach guard would now refuse it: the engagement is archived or closed,
 * its client is archived (400), or the caller cannot see clients (403). Then
 * the copy is Internal and `notice` says so, rather than failing the copy or
 * silently dropping the link.
 */
async function engagementForCopy(
  userEmail: string | undefined,
  workspaceId: string,
  engagementId: string | null,
): Promise<{ engagementId: string | null; notice: string | null }> {
  if (!engagementId) return { engagementId: null, notice: null };
  try {
    await assertEngagementAttachable(userEmail, workspaceId, engagementId);
    return { engagementId, notice: null };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError) {
      const notice =
        error instanceof ForbiddenError ? NO_ACCESS_NOTICE : ENDED_NOTICE;
      logger.info("Duplicated project made Internal", {
        workspaceId,
        engagementId,
        reason: error.message,
      });
      return { engagementId: null, notice };
    }
    throw error;
  }
}

/**
 * Creates a new project by copying metadata from an existing project (no task
 * copy), including its engagement where the attach guard still allows it.
 * Returns the project plus `engagementNotice`: null when the link carried
 * over (or there was none), otherwise a sentence saying the copy is Internal.
 */
export default async function duplicateProject(
  projectId: string,
  workspaceId: string,
  userId: string,
  userEmail: string | undefined,
) {
  const source = await getProject(projectId, workspaceId);
  const { engagementId, notice } = await engagementForCopy(
    userEmail,
    workspaceId,
    source.engagementId ?? null,
  );
  const settings =
    source.settings &&
    typeof source.settings === "object" &&
    source.settings !== null
      ? (source.settings as Record<string, unknown>)
      : {};

  const suffix = Date.now().toString(36).slice(-5);
  const name = `${source.name.slice(0, 80)} (Copy)`.slice(0, 100);
  const slugRaw =
    (source.slug || "p").replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "p";
  const slug = `${slugRaw}${suffix}`.slice(0, 10);

  const created = await createProject(
    {
      workspaceId,
      name,
      engagementId,
      description: source.description ?? undefined,
      icon: source.icon ?? "Layout",
      slug,
      status: (source.status as string | undefined) ?? "planning",
      category: (settings.category as string | undefined) ?? "development",
      priority: (source.priority as string | undefined) ?? "medium",
      visibility: (settings.visibility as string | undefined) ?? "team",
      allowGuestAccess: Boolean(settings.allowGuestAccess),
      requireApprovalForJoining: settings.requireApprovalForJoining !== false,
      timeTrackingEnabled: settings.timeTrackingEnabled !== false,
      requireTimeEntry: Boolean(settings.requireTimeEntry),
      enableSubtasks: settings.enableSubtasks !== false,
      enableDependencies: settings.enableDependencies !== false,
      enableBudgetTracking: Boolean(settings.enableBudgetTracking),
      startDate: source.startDate?.toISOString?.(),
      endDate: source.dueDate?.toISOString?.(),
      budget: typeof settings.budget === "number" ? settings.budget : 0,
      estimatedHours:
        typeof settings.estimatedHours === "number"
          ? settings.estimatedHours
          : 0,
      emailNotifications: settings.emailNotifications !== false,
      slackNotifications: Boolean(settings.slackNotifications),
    },
    userId,
    userEmail,
  );
  return { ...created, engagementNotice: notice };
}
