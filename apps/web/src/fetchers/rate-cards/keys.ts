export const rateCardKeys = {
  all: (ws: string) => ["rate-cards", ws] as const,
  list: (ws: string, engagementId?: string) =>
    ["rate-cards", ws, engagementId ?? null] as const,
};
