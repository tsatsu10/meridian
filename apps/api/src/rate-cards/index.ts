import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
} from "../clients/lib/authorize";
import { idParamSchema, rejectInvalid } from "../clients/lib/validation";
import { checkWorkspacePermission } from "../middlewares/rbac";
import createRateCard from "./controllers/create-rate-card";
import listRateCards from "./controllers/list-rate-cards";
import updateRateCard from "./controllers/update-rate-card";
import { loadAuthorizedRateCard } from "./lib/load-rate-card";
import {
  createRateCardSchema,
  listRateCardsQuerySchema,
  updateRateCardSchema,
} from "./lib/validation";

/** costRate is payroll: only a caller who can write rates may see it. */
async function maySeeCost(email: string | undefined, workspaceId: string) {
  return (await checkWorkspacePermission(email, workspaceId, CLIENT_WRITE))
    .allowed;
}

/**
 * Rate cards. Reads gate on canViewClients, writes on canManageClients. A card
 * is never edited: PATCH inserts a superseding card and POST /:id/archive does
 * not exist. Cards feed resolveRate; see time-entry/lib/resolve-rate.ts.
 */
const rateCards = new Hono<{ Variables: { userEmail: string } }>()
  .get(
    "/",
    zValidator("query", listRateCardsQuerySchema, rejectInvalid),
    async (c) => {
      const query = c.req.valid("query");
      const email = c.get("userEmail");
      await authorizeWorkspace(email, query.workspaceId, CLIENT_READ);
      return c.json(
        await listRateCards(query, {
          includeCost: await maySeeCost(email, query.workspaceId),
        }),
      );
    },
  )
  .post(
    "/",
    zValidator("json", createRateCardSchema, rejectInvalid),
    async (c) => {
      const input = c.req.valid("json");
      await authorizeWorkspace(
        c.get("userEmail"),
        input.workspaceId,
        CLIENT_WRITE,
      );
      // Passing CLIENT_WRITE means the caller may see cost.
      return c.json(await createRateCard(input, { includeCost: true }), 201);
    },
  )
  .patch(
    "/:id",
    zValidator("param", idParamSchema, rejectInvalid),
    zValidator("json", updateRateCardSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const card = await loadAuthorizedRateCard(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(
        await updateRateCard(card, c.req.valid("json"), { includeCost: true }),
        201,
      );
    },
  );

export default rateCards;
