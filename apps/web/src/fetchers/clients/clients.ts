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
  return apiRequest<ClientDto>(`/clients/${clientId}`);
}

export function createClient(workspaceId: string, input: CreateClientInput) {
  return apiRequest<ClientDto>("/clients", {
    method: "POST",
    body: { ...input, workspaceId },
  });
}

export function updateClient(clientId: string, patch: UpdateClientInput) {
  return apiRequest<ClientDto>(`/clients/${clientId}`, {
    method: "PATCH",
    body: patch,
  });
}

export function archiveClient(clientId: string) {
  return apiRequest<ClientDto>(`/clients/${clientId}/archive`, {
    method: "POST",
  });
}

export function getClientProjects(clientId: string) {
  return apiRequest<ClientProjectDto[]>(`/clients/${clientId}/projects`);
}

export function getContacts(clientId: string) {
  return apiRequest<ContactDto[]>(`/clients/${clientId}/contacts`);
}

export function addContact(clientId: string, input: ContactInput) {
  return apiRequest<ContactDto>(`/clients/${clientId}/contacts`, {
    method: "POST",
    body: input,
  });
}

export function updateContact(
  clientId: string,
  contactId: string,
  patch: UpdateContactInput,
) {
  return apiRequest<ContactDto>(`/clients/${clientId}/contacts/${contactId}`, {
    method: "PATCH",
    body: patch,
  });
}

export function removeContact(clientId: string, contactId: string) {
  return apiRequest<{ success: boolean }>(
    `/clients/${clientId}/contacts/${contactId}`,
    { method: "DELETE" },
  );
}
