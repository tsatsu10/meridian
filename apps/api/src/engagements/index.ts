import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
} from "../clients/lib/authorize";
import { idParamSchema, rejectInvalid } from "../clients/lib/validation";
import archiveEngagement from "./controllers/archive-engagement";
import createEngagement, {
  type EngagementResult,
} from "./controllers/create-engagement";
import getEngagement from "./controllers/get-engagement";
import listEngagements from "./controllers/list-engagements";
import updateEngagement from "./controllers/update-engagement";
import { loadAuthorizedEngagement } from "./lib/load-engagement";
import {
  createEngagementSchema,
  listEngagementsQuerySchema,
  updateEngagementSchema,
} from "./lib/validation";

/**
 * The 400 for type-specific validation failures. The shared error handler only
 * exposes `details` in development, and the web form needs the per-field
 * messages everywhere, so the field list travels as `error.errors`:
 *   { error: { message, code: "VALIDATION_ERROR", statusCode: 400,
 *              errors: [{ field, message }] } }
 */
function fieldErrors(result: Extract<EngagementResult, { ok: false }>) {
  return {
    error: {
      message: result.errors[0]?.message ?? "Validation failed",
      code: "VALIDATION_ERROR",
      statusCode: 400,
      errors: result.errors,
    },
  };
}

/**
 * Engagements. Reads gate on canViewClients, writes on canManageClients. No
 * DELETE route: engagements are archived, never deleted.
 *
 * List and create take a caller-supplied workspace (authorizeWorkspace); the
 * :id routes authorize against the loaded row's own workspace.
 */
const engagements = new Hono<{ Variables: { userEmail: string } }>()
  .get(
    "/",
    zValidator("query", listEngagementsQuerySchema, rejectInvalid),
    async (c) => {
      const { workspaceId, clientId, includeArchived } = c.req.valid("query");
      await authorizeWorkspace(c.get("userEmail"), workspaceId, CLIENT_READ);
      return c.json(
        await listEngagements(workspaceId, clientId, includeArchived),
      );
    },
  )
  .post(
    "/",
    zValidator("json", createEngagementSchema, rejectInvalid),
    async (c) => {
      const input = c.req.valid("json");
      await authorizeWorkspace(
        c.get("userEmail"),
        input.workspaceId,
        CLIENT_WRITE,
      );
      const result = await createEngagement(input);
      return result.ok
        ? c.json(result.engagement, 201)
        : c.json(fieldErrors(result), 400);
    },
  )
  .get("/:id", zValidator("param", idParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid("param");
    return c.json(
      getEngagement(
        await loadAuthorizedEngagement(c.get("userEmail"), id, CLIENT_READ),
      ),
    );
  })
  .patch(
    "/:id",
    zValidator("param", idParamSchema, rejectInvalid),
    zValidator("json", updateEngagementSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const { engagement, clientName } = await loadAuthorizedEngagement(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      const result = await updateEngagement(
        engagement,
        clientName,
        c.req.valid("json"),
      );
      return result.ok
        ? c.json(result.engagement)
        : c.json(fieldErrors(result), 400);
    },
  )
  .post(
    "/:id/archive",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const { engagement, clientName } = await loadAuthorizedEngagement(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(await archiveEngagement(engagement.id, clientName));
    },
  );

export default engagements;
