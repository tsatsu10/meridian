/**
 * Update Workspace Settings Controller
 * Updates workspace configuration with validation
 */

import { eq, and, sql } from "drizzle-orm";
import { getDatabase } from "../../database/connection";
import {
  workspaceTable,
  workspaceMembers,
  userTable,
} from "../../database/schema";
import { ForbiddenError, NotFoundError } from "../../core/ErrorHandler";
import { ValidationError } from "../../utils/errors";

/**
 * A timezone is valid only if it is exactly "UTC", or it contains a "/"
 * (rejecting abbreviations like "EST" and bare offsets), exists
 * case-sensitively in Postgres pg_timezone_names (Postgres is the authority:
 * day and billing-period boundaries are computed there), and the JS runtime
 * can also format dates in it. The name is bound as a parameter, never
 * interpolated.
 */
export async function isValidTimeZone(timeZone: string): Promise<boolean> {
  if (timeZone === "UTC") return true;
  if (!timeZone.includes("/")) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    return false;
  }
  const rows = await getDatabase().execute(
    sql`select 1 from pg_timezone_names where name = ${timeZone} limit 1`,
  );
  return rows.length > 0;
}

/**
 * Roles allowed to edit workspace settings, besides the workspace owner.
 *
 * The check here used to be `role !== "admin" && role !== "manager"`, which
 * did not match the roles this app actually stores. `workspace_members.role`
 * holds: admin, member, workspace-manager, guest, project-manager, team-lead,
 * project-viewer, department-head — and bare "manager" appears nowhere at all.
 * So `workspace-manager`, the top of ROLE_HIERARCHY (10, "OWNER LEVEL"), was
 * rejected while the lower legacy `admin` passed, and any workspace-manager
 * who did not also happen to own the workspace could not edit its settings.
 *
 * `admin` and `manager` are kept because they are legacy values already in the
 * data (29 `admin` rows) that the previous check admitted; dropping them here
 * would revoke access people currently have.
 */
const WORKSPACE_SETTINGS_ROLES = new Set([
  "workspace-manager",
  "admin",
  "manager",
]);

export const MIN_PLAUSIBLE_DAY_SECONDS = 3600;
export const MAX_PLAUSIBLE_DAY_SECONDS = 86400;

export interface UpdateWorkspaceSettingsInput {
  // Basic Info
  name?: string;
  description?: string;
  slug?: string;

  // Member Settings
  allowMemberInvites?: boolean;
  requireAdminApproval?: boolean;
  enableGuestAccess?: boolean;
  autoRemoveInactive?: boolean;
  inactivityDays?: number;
  maxMembers?: number | null;

  // Project Defaults
  defaultProjectVisibility?: "private" | "team" | "workspace";
  defaultTaskPriority?: "low" | "medium" | "high" | "urgent";
  enableTimeTracking?: boolean;
  requireTaskApproval?: boolean;

  // Workspace Preferences
  workingDays?: string[];
  workingHoursStart?: string;
  workingHoursEnd?: string;
  timezone?: string;
  plausibleDaySeconds?: number;
  dateFormat?: string;
  timeFormat?: "12h" | "24h";

  // Feature Flags
  enableAutomation?: boolean;
  enableCalendar?: boolean;
  enableMessaging?: boolean;
  enableAnalytics?: boolean;

  // Branding
  primaryColor?: string;
  accentColor?: string;
  customDomain?: string | null;
}

export default async function updateWorkspaceSettings(
  userEmail: string,
  workspaceId: string,
  updates: UpdateWorkspaceSettingsInput,
) {
  const db = getDatabase();

  // Verify user is workspace owner or admin
  const [membership] = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userEmail, userEmail),
      ),
    )
    .limit(1);

  if (!membership) {
    throw new ForbiddenError("Access denied: Not a workspace member");
  }

  // `role` is nullable; a member without one is not privileged and falls
  // through to the owner check below, as it did before.
  if (!membership.role || !WORKSPACE_SETTINGS_ROLES.has(membership.role)) {
    // Check if user is workspace owner
    const [workspace] = await db
      .select()
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId))
      .limit(1);

    if (!workspace) {
      throw new NotFoundError("Workspace", workspaceId);
    }

    const [owner] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.email, userEmail))
      .limit(1);

    if (!owner || workspace.ownerId !== owner.id) {
      throw new ForbiddenError(
        "Access denied: Only workspace owners or admins can update settings",
      );
    }
  }

  // Separate basic fields from settings
  const basicUpdates: Record<string, unknown> = {};
  const settingsUpdates: Record<string, unknown> = {};

  // Basic fields that go directly to workspace table
  if (updates.name !== undefined) basicUpdates.name = updates.name;
  if (updates.description !== undefined)
    basicUpdates.description = updates.description;
  if (updates.slug !== undefined) basicUpdates.slug = updates.slug;

  // The timezone is a real column (D19: it decides which day logged time
  // belongs to, when billing periods end, and invoice-number years), not a
  // JSONB preference. An invalid zone would make every day boundary throw at
  // read time, far from here, so refuse it now.
  if (updates.timezone !== undefined) {
    if (!(await isValidTimeZone(updates.timezone))) {
      throw new ValidationError("Invalid timezone", undefined, [
        {
          field: "timezone",
          message: `"${updates.timezone}" is not a recognised IANA timezone`,
        },
      ]);
    }
    basicUpdates.timezone = updates.timezone;
  }

  // Real column, read by the timer-stop logic: a stopped timer longer than
  // this is flagged needs-review and held out of billable value. Bounded to
  // 1h..24h: below an hour every ordinary session would be flagged, and above
  // a day the flag could never fire.
  if (updates.plausibleDaySeconds !== undefined) {
    const seconds = updates.plausibleDaySeconds;
    if (
      !Number.isInteger(seconds) ||
      seconds < MIN_PLAUSIBLE_DAY_SECONDS ||
      seconds > MAX_PLAUSIBLE_DAY_SECONDS
    ) {
      throw new ValidationError("Invalid plausible day", undefined, [
        {
          field: "plausibleDaySeconds",
          message: `Must be a whole number of seconds between ${MIN_PLAUSIBLE_DAY_SECONDS} (1 hour) and ${MAX_PLAUSIBLE_DAY_SECONDS} (24 hours)`,
        },
      ]);
    }
    basicUpdates.plausibleDaySeconds = seconds;
  }

  // Everything else goes to settings JSONB
  const settingsFields = [
    "allowMemberInvites",
    "requireAdminApproval",
    "enableGuestAccess",
    "autoRemoveInactive",
    "inactivityDays",
    "maxMembers",
    "defaultProjectVisibility",
    "defaultTaskPriority",
    "enableTimeTracking",
    "requireTaskApproval",
    "workingDays",
    "workingHoursStart",
    "workingHoursEnd",
    "dateFormat",
    "timeFormat",
    "enableAutomation",
    "enableCalendar",
    "enableMessaging",
    "enableAnalytics",
    "primaryColor",
    "accentColor",
    "customDomain",
  ];

  for (const field of settingsFields) {
    if (updates[field as keyof UpdateWorkspaceSettingsInput] !== undefined) {
      settingsUpdates[field] =
        updates[field as keyof UpdateWorkspaceSettingsInput];
    }
  }

  // Get current workspace to merge settings
  const [currentWorkspace] = await db
    .select()
    .from(workspaceTable)
    .where(eq(workspaceTable.id, workspaceId))
    .limit(1);

  if (!currentWorkspace) {
    throw new NotFoundError("Workspace");
  }

  const currentSettings =
    (currentWorkspace.settings as Record<string, unknown>) || {};
  const mergedSettings = { ...currentSettings, ...settingsUpdates };

  // Update workspace
  const [updatedWorkspace] = await db
    .update(workspaceTable)
    .set({
      ...basicUpdates,
      ...(Object.keys(settingsUpdates).length > 0
        ? { settings: mergedSettings }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(workspaceTable.id, workspaceId))
    .returning();

  return updatedWorkspace;
}
