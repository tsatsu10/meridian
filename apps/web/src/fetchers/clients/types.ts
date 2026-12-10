/**
 * Shapes returned by /api/clients and /api/engagements. Money is integer minor
 * units in the client's currency, durations are seconds, dates are ISO strings.
 * A `contact` is the person at a `client`; neither is the `client` RBAC role.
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
  createdAt: string;
};

export type ClientListItemDto = ClientDto & {
  engagementCount: number;
  openValueMinor: number;
  lastActivityAt: string;
};

export type ContactDto = {
  id: string;
  clientId: string;
  name: string;
  email: string;
  roleTitle: string | null;
  phone: string | null;
  isPrimary: boolean;
  userId: string | null;
  createdAt: string;
};

export type ClientProjectDto = {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  status: string;
  priority: string | null;
  dueDate: string | null;
  engagementId: string;
  engagementName: string;
};

export type EngagementDto = {
  id: string;
  clientId: string;
  clientName: string;
  /** The client is archived; the engagement takes no new projects. */
  clientIsArchived: boolean;
  name: string;
  type: string;
  status: string;
  /** Calendar date, "YYYY-MM-DD". Never parse with `new Date()`. */
  startsOn: string | null;
  /** Calendar date, "YYYY-MM-DD". */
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
  createdAt: string;
};

export type CreateClientInput = {
  name: string;
  currency: string;
  legalName?: string | null;
  billingEmail?: string | null;
  billingAddress?: string | null;
  taxReference?: string | null;
  notes?: string | null;
};
export type UpdateClientInput = Partial<CreateClientInput>;

export type ContactInput = {
  name: string;
  email: string;
  roleTitle?: string | null;
  phone?: string | null;
  isPrimary?: boolean;
};
export type UpdateContactInput = Partial<ContactInput>;

export type EngagementTerms = {
  name: string;
  type: string;
  status?: string;
  startsOn?: string | null;
  endsOn?: string | null;
  defaultBillRate?: number | null;
  budgetAmount?: number | null;
  budgetSeconds?: number | null;
  period?: string;
  rollover?: string;
  rolloverCapSeconds?: number | null;
  roundingIncrementMinutes?: number;
  notes?: string | null;
};
export type CreateEngagementInput = EngagementTerms & { clientId: string };
export type UpdateEngagementInput = Partial<EngagementTerms>;

export type EngagementListOptions = {
  clientId?: string;
  includeArchived?: boolean;
};
