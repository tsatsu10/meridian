import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import addContact from "./controllers/add-contact";
import archiveClient from "./controllers/archive-client";
import createClient from "./controllers/create-client";
import getClient from "./controllers/get-client";
import listClients from "./controllers/list-clients";
import listClientProjects from "./controllers/list-client-projects";
import listContacts from "./controllers/list-contacts";
import removeContact from "./controllers/remove-contact";
import restoreClient from "./controllers/restore-client";
import updateClient from "./controllers/update-client";
import updateContact from "./controllers/update-contact";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
  loadAuthorizedClient,
} from "./lib/authorize";
import {
  addContactSchema,
  contactParamSchema,
  createClientSchema,
  idParamSchema,
  listQuerySchema,
  rejectInvalid,
  updateClientSchema,
  updateContactSchema,
} from "./lib/validation";

/**
 * Clients. Reads gate on canViewClients, writes on canManageClients.
 * There is deliberately no DELETE route: clients are archived, never
 * deleted, because invoices reference them permanently. Archive is undone
 * with POST /:id/restore.
 *
 * Contacts live under /:id/contacts. Every contacts route first loads and
 * authorizes the client (GET on canViewClients, the rest on canManageClients);
 * contacts may be deleted, clients may not.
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
  )
  .post(
    "/:id/restore",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(await restoreClient(client.id));
    },
  )
  .get(
    "/:id/projects",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_READ,
      );
      return c.json(await listClientProjects(client));
    },
  )
  .get(
    "/:id/contacts",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_READ,
      );
      return c.json(await listContacts(client.id));
    },
  )
  .post(
    "/:id/contacts",
    zValidator("param", idParamSchema, rejectInvalid),
    zValidator("json", addContactSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(await addContact(client.id, c.req.valid("json")), 201);
    },
  )
  .patch(
    "/:id/contacts/:contactId",
    zValidator("param", contactParamSchema, rejectInvalid),
    zValidator("json", updateContactSchema, rejectInvalid),
    async (c) => {
      const { id, contactId } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      return c.json(
        await updateContact(client.id, contactId, c.req.valid("json")),
      );
    },
  )
  .delete(
    "/:id/contacts/:contactId",
    zValidator("param", contactParamSchema, rejectInvalid),
    async (c) => {
      const { id, contactId } = c.req.valid("param");
      const client = await loadAuthorizedClient(
        c.get("userEmail"),
        id,
        CLIENT_WRITE,
      );
      await removeContact(client.id, contactId);
      return c.json({ success: true });
    },
  );

export default clients;
