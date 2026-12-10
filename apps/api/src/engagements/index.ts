import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
} from "../clients/lib/authorize";
import { idParamSchema, rejectInvalid } from "../clients/lib/validation";
import archiveEngagement from "./controllers/archive-engagement";
import createEngagement from "./controllers/create-engagement";
import getEngagement from "./controllers/get-engagement";
import listEngagements from "./controllers/list-engagements";
import restoreEngagement from "./controllers/restore-engagement";
import updateEngagement from "./controllers/update-engagement";
import { loadAuthorizedEngagement } from "./lib/load-engagement";
import {
  createEngagementSchema,
  listEngagementsQuerySchema,
  updateEngagementSchema,
} from "./lib/validation";

/**
 * Engagements. Reads gate on canViewClients, writes on canManageClients. No
 * DELETE route: engagements are archived, never deleted, and restored with
 * POST /:id/restore.
 *
 * List and create take a caller-supplied workspace (authorizeWorkspace); the
 * :id routes authorize against the loaded row's own workspace.
 *
 * Type-specific validation failures throw ValidationError with per-field
 * `errors`, which the error handler serialises as `error.errors` (VAL_001).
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
      return c.json(await createEngagement(input), 201);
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
      return c.json(
        await updateEngagement(engagement, clientName, c.req.valid("json")),
      );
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
  )
  .post(
    "/:id/restore",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const { engagement, clientName } = await loadAuthorizedEngagement(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(
        await restoreEngagement(
          engagement.id,
          engagement.workspaceId,
          engagement.clientId,
          clientName,
        ),
      );
    },
  );

export default engagements;
