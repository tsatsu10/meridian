import type { ClientContact } from "../../database/schema";

/** What the API returns for a contact (the person, not the `client` role login). */
export type ContactDto = {
  id: string;
  clientId: string;
  name: string;
  email: string;
  roleTitle: string | null;
  phone: string | null;
  isPrimary: boolean;
  /** Bridge to a `client` role login. Always null until Project 9. */
  userId: string | null;
  createdAt: Date;
};

export function toContactDto(row: ClientContact): ContactDto {
  return {
    id: row.id,
    clientId: row.clientId,
    name: row.name,
    email: row.email,
    roleTitle: row.roleTitle,
    phone: row.phone,
    isPrimary: row.isPrimary,
    userId: row.userId,
    createdAt: row.createdAt,
  };
}
