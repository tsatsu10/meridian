/** Mirrors apps/api/src/rate-cards/lib/rate-card-dto.ts (dates arrive as ISO strings). */
export type RateCardDto = {
  id: string;
  workspaceId: string;
  engagementId: string | null;
  userId: string | null;
  role: string | null;
  /** Integer minor units per hour. */
  billRate: number | null;
  /** Absent (not null) unless the caller may manage clients: it is payroll. */
  costRate?: number | null;
  effectiveFrom: string;
  createdAt: string;
  /** The card in force for its exact scope right now. */
  isCurrent: boolean;
};

export type CreateRateCardInput = {
  workspaceId: string;
  engagementId?: string;
  userId?: string;
  role?: string;
  billRate?: number;
  costRate?: number;
};

/** A change is a superseding card: scope is fixed, only the rates move. */
export type SupersedeRateCardInput = {
  billRate?: number;
  costRate?: number;
};
