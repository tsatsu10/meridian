import { Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { ContactDto } from "@/fetchers/clients/types";
import useAddContact from "@/hooks/mutations/clients/use-add-contact";
import useRemoveContact from "@/hooks/mutations/clients/use-remove-contact";
import useUpdateContact from "@/hooks/mutations/clients/use-update-contact";
import useGetClientContacts from "@/hooks/queries/clients/use-get-client-contacts";
import { ApiError } from "@/lib/api-request";
import { userMessage } from "@/lib/user-message";
import { ConfirmActionDialog } from "./confirm-archive-dialog";

type ContactListProps = {
  workspaceId: string;
  clientId: string;
  canManageClients: boolean;
};

type FieldKey = "name" | "email" | "roleTitle" | "phone";

function ContactFormDialog({
  workspaceId,
  clientId,
  contact,
  onClose,
}: {
  workspaceId: string;
  clientId: string;
  contact?: ContactDto;
  onClose: () => void;
}) {
  const baseId = useId();
  const addContact = useAddContact();
  const updateContact = useUpdateContact();
  const [values, setValues] = useState({
    name: contact?.name ?? "",
    email: contact?.email ?? "",
    roleTitle: contact?.roleTitle ?? "",
    phone: contact?.phone ?? "",
    isPrimary: contact?.isPrimary ?? false,
  });
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<FieldKey, string>>
  >({});
  const [formError, setFormError] = useState<string | null>(null);
  const pending = addContact.isPending || updateContact.isPending;
  const action = contact ? "save the contact" : "add the contact";

  const setText = (key: FieldKey) => (value: string) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const errors: Partial<Record<FieldKey, string>> = {};
    if (!values.name.trim()) errors.name = "Enter the contact's name.";
    if (!values.email.trim()) errors.email = "Enter the contact's email.";
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    const input = {
      name: values.name.trim(),
      email: values.email.trim(),
      roleTitle: values.roleTitle.trim() || null,
      phone: values.phone.trim() || null,
      isPrimary: values.isPrimary,
    };
    try {
      if (contact) {
        await updateContact.mutateAsync({
          workspaceId,
          clientId,
          contactId: contact.id,
          patch: input,
        });
      } else {
        await addContact.mutateAsync({ workspaceId, clientId, input });
      }
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.length > 0) {
        const next: Partial<Record<FieldKey, string>> = {};
        for (const { field, message } of error.fieldErrors) {
          if (field in values && field !== "isPrimary")
            next[field as FieldKey] = message;
        }
        if (Object.keys(next).length > 0) {
          setFieldErrors(next);
          return;
        }
      }
      setFormError(userMessage(error, action));
    }
  };

  const textField = (key: FieldKey, label: string, type = "text") => {
    const id = `${baseId}-${key}`;
    const errorId = `${id}-error`;
    return (
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          type={type}
          value={values[key]}
          onChange={(event) => setText(key)(event.target.value)}
          aria-required={key === "name" || key === "email" ? "true" : undefined}
          aria-invalid={fieldErrors[key] ? true : undefined}
          aria-describedby={fieldErrors[key] ? errorId : undefined}
        />
        {fieldErrors[key] && (
          <p id={errorId} className="text-sm text-destructive">
            {fieldErrors[key]}
          </p>
        )}
      </div>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{contact ? "Edit contact" : "Add contact"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          {textField("name", "Name")}
          {textField("email", "Email", "email")}
          {textField("roleTitle", "Role or title")}
          {textField("phone", "Phone")}
          <div className="flex items-center gap-2">
            <input
              id={`${baseId}-primary`}
              type="checkbox"
              checked={values.isPrimary}
              onChange={(event) =>
                setValues((previous) => ({
                  ...previous,
                  isPrimary: event.target.checked,
                }))
              }
            />
            <Label htmlFor={`${baseId}-primary`}>Primary contact</Label>
          </div>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {contact ? "Save contact" : "Add contact"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContactList({
  workspaceId,
  clientId,
  canManageClients,
}: ContactListProps) {
  const headingId = useId();
  const {
    data: contacts,
    isPending,
    isError,
    error,
    refetch,
  } = useGetClientContacts(workspaceId, clientId);
  const updateContact = useUpdateContact();
  const removeContact = useRemoveContact();
  const [editing, setEditing] = useState<ContactDto | "new" | null>(null);
  const [removing, setRemoving] = useState<ContactDto | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const makePrimary = async (contact: ContactDto) => {
    setRowError(null);
    try {
      await updateContact.mutateAsync({
        workspaceId,
        clientId,
        contactId: contact.id,
        patch: { isPrimary: true },
      });
    } catch (e) {
      setRowError(userMessage(e, "make this contact primary"));
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setRowError(null);
    try {
      await removeContact.mutateAsync({
        workspaceId,
        clientId,
        contactId: removing.id,
      });
      setRemoving(null);
    } catch (e) {
      setRowError(userMessage(e, "remove the contact"));
    }
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          Contacts
        </h2>
        {canManageClients && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEditing("new")}
            leftIcon={<Plus aria-hidden="true" />}
          >
            Add contact
          </Button>
        )}
      </div>

      {isPending ? (
        <output aria-label="Loading contacts" className="block space-y-2">
          {[0, 1].map((n) => (
            <Skeleton
              key={n}
              data-testid="contact-skeleton"
              className="h-12 w-full"
            />
          ))}
        </output>
      ) : isError ? (
        <div role="alert" className="space-y-2">
          <p>{userMessage(error, "load contacts")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry loading contacts
          </Button>
        </div>
      ) : contacts.length === 0 ? (
        <p className="text-muted-foreground">No contacts yet.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {contacts.map((contact) => (
            <li
              key={contact.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div>
                <p className="font-medium">
                  {contact.name}
                  {contact.isPrimary && (
                    <span className="ml-2 rounded border px-1.5 py-0.5 text-xs">
                      Primary contact
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {[contact.roleTitle, contact.email, contact.phone]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {canManageClients && (
                <div className="flex gap-2">
                  {!contact.isPrimary && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updateContact.isPending}
                      onClick={() => makePrimary(contact)}
                      aria-label={`Make ${contact.name} primary`}
                    >
                      Make primary
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(contact)}
                    aria-label={`Edit ${contact.name}`}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRowError(null);
                      setRemoving(contact);
                    }}
                    aria-label={`Remove ${contact.name}`}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {rowError && !removing && (
        <p role="alert" className="text-sm text-destructive">
          {rowError}
        </p>
      )}

      {canManageClients && editing && (
        <ContactFormDialog
          workspaceId={workspaceId}
          clientId={clientId}
          contact={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {canManageClients && (
        <ConfirmActionDialog
          open={removing !== null}
          onOpenChange={(open) => !open && setRemoving(null)}
          title="Remove this contact?"
          description={`${removing?.name ?? "This contact"} will no longer be listed for this client.`}
          confirmLabel="Remove contact"
          onConfirm={confirmRemove}
          pending={removeContact.isPending}
          error={removing ? rowError : null}
        />
      )}
    </section>
  );
}

export default ContactList;
