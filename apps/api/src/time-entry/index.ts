import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  authorizeWorkspace,
  CLIENT_READ,
  CLIENT_WRITE,
} from "../clients/lib/authorize";
import { idParamSchema, rejectInvalid } from "../clients/lib/validation";
import { getDatabase } from "../database/connection";
import { taskTable, userTable, workspaceTable } from "../database/schema";
import { NotFoundError, UnauthorizedError } from "../utils/errors";
import confirmEntry from "./controllers/confirm-entry";
import getRunningTimer from "./controllers/get-running-timer";
import getTimeEntriesByTaskId from "./controllers/get-time-entries";
import getTimeEntry from "./controllers/get-time-entry";
import getUnbilledValue from "./controllers/get-unbilled-value";
import listTimeEntries from "./controllers/list-time-entries";
import logTime from "./controllers/log-time";
import startTimer from "./controllers/start-timer";
import stopTimer from "./controllers/stop-timer";
import {
  authorizeProject,
  authorizeWorkspaceTracking,
  maySeeColleaguesTime,
  presentEntry,
} from "./lib/access";

/**
 * Deliberately no startTime, endTime or duration: the server's clock decides
 * all three. z.object strips anything else a client sends.
 */
const startTimerSchema = z.object({
  projectId: z.string().min(1),
  taskId: z.string().min(1).optional(),
  description: z.string().trim().max(2000).optional(),
});

/** Controllers re-validate; this gives the client a field-level 400 first. */
const logTimeSchema = z.object({
  projectId: z.string().min(1),
  taskId: z.string().min(1).optional(),
  durationSeconds: z.number(),
  on: z.string().min(1),
  description: z.string().trim().max(2000).optional(),
  isBillable: z.boolean().optional(),
});

const listSchema = z.object({
  from: z.string().min(1, "from is required."),
  to: z.string().min(1, "to is required."),
});

const unbilledSchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required."),
  groupBy: z.enum(["client", "engagement", "person"]),
});

const contextSchema = z.object({
  workspaceId: z.string().min(1, "workspaceId is required."),
});

async function callerId(userEmail: string | undefined): Promise<string> {
  if (!userEmail) throw new UnauthorizedError();
  const [user] = await getDatabase()
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, userEmail))
    .limit(1);
  if (!user) throw new UnauthorizedError();
  return user.id;
}

/**
 * Time entries. Every route is scoped to the workspace that owns the entry's
 * project, and costRate is stripped unless the caller holds canManageClients
 * there (see lib/access.ts).
 *
 * The legacy POST / and PUT /:id are gone: POST let any signed-in user create
 * an entry on any workspace's task, and PUT took a client-supplied duration.
 * Time is recorded through start/stop (and manual entry), never typed in.
 *
 * Static paths are registered before /:id so it cannot swallow them.
 */
const timeEntry = new Hono<{
  Variables: {
    userEmail: string;
  };
}>()
  .post(
    "/start",
    zValidator("json", startTimerSchema, rejectInvalid),
    async (c) => {
      const email = c.get("userEmail");
      const userId = await callerId(email);
      const entry = await startTimer({ userId, ...c.req.valid("json") });
      return c.json(await presentEntry(email, entry), 201);
    },
  )
  .post("/stop", async (c) => {
    // The body is never read: a stop carries no client-supplied values.
    const email = c.get("userEmail");
    const entry = await stopTimer({ userId: await callerId(email) });
    return c.json(await presentEntry(email, entry));
  })
  .post("/log", zValidator("json", logTimeSchema, rejectInvalid), async (c) => {
    const email = c.get("userEmail");
    const userId = await callerId(email);
    const entry = await logTime({ userId, ...c.req.valid("json") });
    return c.json(await presentEntry(email, entry), 201);
  })
  .get("/running", async (c) => {
    const email = c.get("userEmail");
    const running = await getRunningTimer(await callerId(email));
    if (!running) return c.json(null);
    return c.json({
      ...(await presentEntry(email, running.entry)),
      project: running.project,
    });
  })
  .get("/", zValidator("query", listSchema, rejectInvalid), async (c) => {
    const email = c.get("userEmail");
    const { from, to } = c.req.valid("query");
    const rows = await listTimeEntries({
      userId: await callerId(email),
      userEmail: email,
      from: new Date(from),
      to: new Date(to),
    });
    return c.json(
      await Promise.all(
        rows.map(async ({ entry, project }) => ({
          ...(await presentEntry(email, entry)),
          project,
        })),
      ),
    );
  })
  .get(
    "/context",
    zValidator("query", contextSchema, rejectInvalid),
    async (c) => {
      const { workspaceId } = c.req.valid("query");
      await authorizeWorkspaceTracking(c.get("userEmail"), workspaceId);
      const [workspace] = await getDatabase()
        .select({
          timezone: workspaceTable.timezone,
          plausibleDaySeconds: workspaceTable.plausibleDaySeconds,
        })
        .from(workspaceTable)
        .where(eq(workspaceTable.id, workspaceId))
        .limit(1);
      if (!workspace) throw new NotFoundError("Workspace");
      return c.json(workspace);
    },
  )
  .get(
    "/task/:taskId",
    zValidator("param", z.object({ taskId: z.string().min(1) }), rejectInvalid),
    async (c) => {
      const { taskId } = c.req.valid("param");
      const [task] = await getDatabase()
        .select({ projectId: taskTable.projectId })
        .from(taskTable)
        .where(eq(taskTable.id, taskId))
        .limit(1);
      if (!task) throw new NotFoundError("Task");
      const email = c.get("userEmail");
      const { workspaceId } = await authorizeProject(
        email,
        task.projectId,
        "Task",
      );
      // R30: colleagues' entries only for canViewClients holders; everyone
      // else sees their own. This projection carries no costRate (R6).
      if (await maySeeColleaguesTime(email, workspaceId)) {
        return c.json(await getTimeEntriesByTaskId(taskId));
      }
      const [caller] = email
        ? await getDatabase()
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.email, email))
            .limit(1)
        : [];
      if (!caller) return c.json([]);
      return c.json(await getTimeEntriesByTaskId(taskId, caller.id));
    },
  )
  .get(
    "/unbilled",
    zValidator("query", unbilledSchema, rejectInvalid),
    async (c) => {
      const { workspaceId, groupBy } = c.req.valid("query");
      // Per-person figures reveal who earns what, so they need the stronger key.
      await authorizeWorkspace(
        c.get("userEmail"),
        workspaceId,
        groupBy === "person" ? CLIENT_WRITE : CLIENT_READ,
      );
      return c.json(await getUnbilledValue({ workspaceId, groupBy }));
    },
  )
  .post(
    "/:id/confirm",
    zValidator("param", idParamSchema, rejectInvalid),
    async (c) => {
      const email = c.get("userEmail");
      const entry = await confirmEntry({
        entryId: c.req.valid("param").id,
        userEmail: email,
      });
      return c.json(await presentEntry(email, entry));
    },
  )
  .get("/:id", zValidator("param", idParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid("param");
    const email = c.get("userEmail");
    const entry = await getTimeEntry(id);
    if (!entry) throw new NotFoundError("Time entry");
    const { workspaceId } = await authorizeProject(
      email,
      entry.projectId,
      "Time entry",
    );
    // R30: another person's entry is a 404 (not a 403, so existence does not
    // leak) unless the caller holds canViewClients in this workspace.
    if (!(await maySeeColleaguesTime(email, workspaceId))) {
      const [caller] = email
        ? await getDatabase()
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.email, email))
            .limit(1)
        : [];
      if (!caller || caller.id !== entry.userId) {
        throw new NotFoundError("Time entry");
      }
    }
    return c.json(await presentEntry(email, entry));
  });

export default timeEntry;
