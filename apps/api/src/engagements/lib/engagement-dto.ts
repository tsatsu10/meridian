import type { Engagement } from "../../database/schema";

/**
 * What the API returns for an engagement. Money is integer minor units in the
 * client's currency, durations are seconds. Like ClientDto it omits
 * workspaceId and updatedAt; `clientName` is joined in so the web never needs a
 * second request to label a row.
 */
export type EngagementDto = {
  id: string;
  clientId: string;
  clientName: string;
  /** The client is archived: the engagement takes no new work (F4). */
  clientIsArchived: boolean;
  name: string;
  type: string;
  status: string;
  /** Calendar dates, YYYY-MM-DD. Never an instant: no time zone moves them. */
  startsOn: string | null;
  endsOn: string | null;
  defaultBillRate: number | null;
  budgetAmount: number | null;
  budgetSeconds: number | null;
  period: string;
  rollover: string;
  rolloverCapSeconds: number | null;
  roundingIncrementMinutes: number;
  notes: string | null;
  isArchived: boolean;
  createdAt: Date;
};

/** The two facts about the client every engagement response carries. */
export type EngagementClientRef = { name: string; isArchived: boolean };

export function toEngagementDto(
  row: Engagement,
  client: EngagementClientRef,
): EngagementDto {
  return {
    id: row.id,
    clientId: row.clientId,
    clientName: client.name,
    clientIsArchived: client.isArchived,
    name: row.name,
    type: row.type,
    status: row.status,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    defaultBillRate: row.defaultBillRate,
    budgetAmount: row.budgetAmount,
    budgetSeconds: row.budgetSeconds,
    period: row.period,
    rollover: row.rollover,
    rolloverCapSeconds: row.rolloverCapSeconds,
    roundingIncrementMinutes: row.roundingIncrementMinutes,
    notes: row.notes,
    isArchived: row.isArchived,
    createdAt: row.createdAt,
  };
}
