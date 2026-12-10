import type { Client } from "../../database/schema";

/**
 * What the API returns for a client. Deliberately omits workspaceId and
 * updatedAt: the caller already knows the workspace it asked about.
 */
export type ClientDto = {
  id: string;
  name: string;
  legalName: string | null;
  currency: string;
  billingEmail: string | null;
  billingAddress: string | null;
  taxReference: string | null;
  notes: string | null;
  isArchived: boolean;
  createdAt: Date;
};

/** A client as it appears in the list: the DTO plus the derived columns. */
export type ClientListItemDto = ClientDto & {
  /** Non-archived engagements. */
  engagementCount: number;
  /**
   * Sum of budget_amount (integer minor units, null counts as 0) over the
   * client's non-archived draft, active or paused engagements.
   */
  openValueMinor: number;
  /** Latest of the client's and its non-archived engagements' updated_at. */
  lastActivityAt: Date;
};

export function toClientDto(row: Client): ClientDto {
  return {
    id: row.id,
    name: row.name,
    legalName: row.legalName,
    currency: row.currency,
    billingEmail: row.billingEmail,
    billingAddress: row.billingAddress,
    taxReference: row.taxReference,
    notes: row.notes,
    isArchived: row.isArchived,
    createdAt: row.createdAt,
  };
}
