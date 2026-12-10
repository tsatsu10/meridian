import { apiRequest, buildQuery } from "@/lib/api-request";
import type {
  ClientDto,
  ClientListItemDto,
  ClientProjectDto,
  ContactDto,
  ContactInput,
  CreateClientInput,
  UpdateClientInput,
  UpdateContactInput,
} from "./types";

export function getClients(
  workspaceId: string,
  options: { includeArchived?: boolean } = {},
) {
  return apiRequest<ClientListItemDto[]>(
    `/clients${buildQuery({ workspaceId, includeArchived: options.includeArchived })}`,
  );
}

export function getClient(clientId: string) {
  return apiRequest<ClientDto>(`/clients/${encodeURIComponent(clientId)}`);
}

export function createClient(workspaceId: string, input: CreateClientInput) {
  return apiRequest<ClientDto>("/clients", {
    method: "POST",
    body: { ...input, workspaceId },
  });
}

export function updateClient(clientId: string, patch: UpdateClientInput) {
  return apiRequest<ClientDto>(`/clients/${encodeURIComponent(clientId)}`, {
    method: "PATCH",
    body: patch,
  });
}

export function archiveClient(clientId: string) {
  return apiRequest<ClientDto>(
    `/clients/${encodeURIComponent(clientId)}/archive`,
    {
      method: "POST",
    },
  );
}

export function restoreClient(clientId: string) {
  return apiRequest<ClientDto>(
    `/clients/${encodeURIComponent(clientId)}/restore`,
    {
      method: "POST",
    },
  );
}

export function getClientProjects(clientId: string) {
  return apiRequest<ClientProjectDto[]>(
    `/clients/${encodeURIComponent(clientId)}/projects`,
  );
}

export function getContacts(clientId: string) {
  return apiRequest<ContactDto[]>(
    `/clients/${encodeURIComponent(clientId)}/contacts`,
  );
}

export function addContact(clientId: string, input: ContactInput) {
  return apiRequest<ContactDto>(
    `/clients/${encodeURIComponent(clientId)}/contacts`,
    {
      method: "POST",
      body: input,
    },
  );
}

export function updateContact(
  clientId: string,
  contactId: string,
  patch: UpdateContactInput,
) {
  return apiRequest<ContactDto>(
    `/clients/${encodeURIComponent(clientId)}/contacts/${encodeURIComponent(contactId)}`,
    {
      method: "PATCH",
      body: patch,
    },
  );
}

export function removeContact(clientId: string, contactId: string) {
  return apiRequest<{ success: boolean }>(
    `/clients/${encodeURIComponent(clientId)}/contacts/${encodeURIComponent(contactId)}`,
    { method: "DELETE" },
  );
}
