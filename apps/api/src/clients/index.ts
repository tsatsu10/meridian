import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import archiveClient from "./controllers/archive-client";
import createClient from "./controllers/create-client";
import getClient from "./controllers/get-client";
import listClients from "./controllers/list-clients";
import updateClient from "./controllers/update-client";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
  loadAuthorizedClient,
} from "./lib/authorize";
import {
  createClientSchema,
  idParamSchema,
  listQuerySchema,
  rejectInvalid,
  updateClientSchema,
} from "./lib/validation";

/**
 * Clients. Reads gate on canViewClients, writes on canManageClients.
 * There is deliberately no DELETE route: clients are archived, never
 * deleted, because invoices reference them permanently.
 *
 * Routes carrying :id load the row and authorize against ITS workspace
 * (loadAuthorizedClient); routes taking a workspaceId from the caller
 * authorize against that (authorizeWorkspace).
 */
const clients = new Hono<{ Variables: { userEmail: string } }>()
  .get("/", zValidator("query", listQuerySchema, rejectInvalid), async (c) => {
    const { workspaceId, includeArchived } = c.req.valid("query");
    await authorizeWorkspace(c.get("userEmail"), workspaceId, CLIENT_READ);
    return c.json(await listClients(workspaceId, includeArchived));
  })
  .post(
    "/",
    zValidator("json", createClientSchema, rejectInvalid),
    async (c) => {
      const input = c.req.valid("json");
      await authorizeWorkspace(
        c.get("userEmail"),
        input.workspaceId,
        CLIENT_WRITE,
      );
      return c.json(await createClient(input), 201);
    },
  )
  .get("/:id", zValidator("param", idParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid("param");
    const client = await loadAuthorizedClient(
      c.get("userEmail"),
      id,
      CLIENT_READ,
    );
    return c.json(getClient(client));
  })
  .patch(
    "/:id",
    zValidator("param", idParamSchema, rejectInvalid),
    zValidator("json", updateClientSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(await updateClient(client, c.req.valid("json")));
    },
  )
  .post(
    "/:id/archive",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(await archiveClient(client.id));
    },
  );

export default clients;
