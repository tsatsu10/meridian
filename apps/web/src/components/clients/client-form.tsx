import { type FormEvent, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ClientDto } from "@/fetchers/clients/types";
import useCreateClient from "@/hooks/mutations/clients/use-create-client";
import useUpdateClient from "@/hooks/mutations/clients/use-update-client";
import { ApiError } from "@/lib/api-request";
import { userMessage } from "@/lib/user-message";

const DEFAULT_CURRENCY = "USD";

/** ISO-4217 codes the runtime knows; Intl.supportedValuesOf is newer than some TS libs. */
function currencyCodes(extra?: string): string[] {
  const supported =
    (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("currency") ?? [];
  const codes = new Set<string>(
    supported.length ? supported : [DEFAULT_CURRENCY],
  );
  if (extra) codes.add(extra);
  return [...codes].sort();
}

export type ClientFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  /** Present = edit this client; absent = create a new one. */
  client?: ClientDto;
  onSaved?: (client: ClientDto) => void;
};

type FieldKey =
  | "name"
  | "legalName"
  | "currency"
  | "billingEmail"
  | "billingAddress"
  | "taxReference"
  | "notes";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

function ClientFormBody({
  workspaceId,
  client,
  onSaved,
  onCancel,
}: Omit<ClientFormProps, "open" | "onOpenChange"> & { onCancel: () => void }) {
  const baseId = useId();
  const isEdit = Boolean(client);
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const [values, setValues] = useState({
    name: client?.name ?? "",
    legalName: client?.legalName ?? "",
    currency: client?.currency ?? DEFAULT_CURRENCY,
    billingEmail: client?.billingEmail ?? "",
    billingAddress: client?.billingAddress ?? "",
    taxReference: client?.taxReference ?? "",
    notes: client?.notes ?? "",
  });
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<FieldKey, string>>
  >({});
  const [formError, setFormError] = useState<string | null>(null);
  const currencies = useMemo(() => currencyCodes(client?.currency), [client]);
  const pending = createClient.isPending || updateClient.isPending;

  const set = (key: FieldKey) => (value: string) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  const idOf = (key: FieldKey) => `${baseId}-${key}`;
  const errorIdOf = (key: FieldKey) => `${baseId}-${key}-error`;
  const fieldProps = (key: FieldKey) => ({
    id: idOf(key),
    "aria-invalid": fieldErrors[key] ? true : undefined,
    "aria-describedby": fieldErrors[key] ? errorIdOf(key) : undefined,
  });

  function showError(error: unknown) {
    const next: Partial<Record<FieldKey, string>> = {};
    if (error instanceof ApiError) {
      for (const { field, message } of error.fieldErrors) {
        if (field in values) next[field as FieldKey] = message;
      }
      // A 409 carries only the sentence. A refused currency change (invoices,
      // or engagement amounts in the current currency) belongs on the
      // currency field; any other conflict is a duplicate name.
      if (error.status === 409 && !next.name && !next.currency) {
        const currencyChanged =
          client !== undefined && values.currency !== client.currency;
        if (currencyChanged && /currency/i.test(error.message)) {
          next.currency = error.message;
        } else {
          next.name = error.message;
        }
      }
    }
    setFieldErrors(next);
    setFormError(
      Object.keys(next).length
        ? null
        : userMessage(error, isEdit ? "save the client" : "create the client"),
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const name = values.name.trim();
    if (!name) {
      setFieldErrors({ name: "Enter a name for the client." });
      return;
    }
    setFieldErrors({});

    const optional = (text: string) => text.trim() || null;
    const common = {
      name,
      currency: values.currency,
      legalName: optional(values.legalName),
      billingEmail: optional(values.billingEmail),
      billingAddress: optional(values.billingAddress),
      taxReference: optional(values.taxReference),
      notes: optional(values.notes),
    };
    const handlers = { onSuccess: onSaved, onError: showError };

    if (client) {
      updateClient.mutate(
        { workspaceId, clientId: client.id, patch: common },
        handlers,
      );
    } else {
      createClient.mutate({ workspaceId, input: common }, handlers);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={idOf("name")}>
          Name <span aria-hidden="true">*</span>
        </Label>
        <Input
          {...fieldProps("name")}
          aria-required="true"
          value={values.name}
          onChange={(e) => set("name")(e.target.value)}
          autoComplete="off"
        />
        <FieldError id={errorIdOf("name")} message={fieldErrors.name} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("legalName")}>Legal name</Label>
        <Input
          {...fieldProps("legalName")}
          value={values.legalName}
          onChange={(e) => set("legalName")(e.target.value)}
        />
        <FieldError
          id={errorIdOf("legalName")}
          message={fieldErrors.legalName}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("currency")}>
          Currency <span aria-hidden="true">*</span>
        </Label>
        <select
          {...fieldProps("currency")}
          aria-required="true"
          value={values.currency}
          onChange={(e) => set("currency")(e.target.value)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {currencies.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
        <FieldError id={errorIdOf("currency")} message={fieldErrors.currency} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("billingEmail")}>Billing email</Label>
        <Input
          {...fieldProps("billingEmail")}
          type="email"
          value={values.billingEmail}
          onChange={(e) => set("billingEmail")(e.target.value)}
        />
        <FieldError
          id={errorIdOf("billingEmail")}
          message={fieldErrors.billingEmail}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("billingAddress")}>Billing address</Label>
        <Textarea
          {...fieldProps("billingAddress")}
          rows={3}
          value={values.billingAddress}
          onChange={(e) => set("billingAddress")(e.target.value)}
        />
        <FieldError
          id={errorIdOf("billingAddress")}
          message={fieldErrors.billingAddress}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("taxReference")}>Tax reference</Label>
        <Input
          {...fieldProps("taxReference")}
          value={values.taxReference}
          onChange={(e) => set("taxReference")(e.target.value)}
        />
        <FieldError
          id={errorIdOf("taxReference")}
          message={fieldErrors.taxReference}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={idOf("notes")}>Notes</Label>
        <Textarea
          {...fieldProps("notes")}
          rows={3}
          value={values.notes}
          onChange={(e) => set("notes")(e.target.value)}
        />
        <FieldError id={errorIdOf("notes")} message={fieldErrors.notes} />
      </div>

      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {isEdit ? "Save changes" : "Create client"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Create (no `client`) or edit (`client` given) a client in a dialog. The form
 * body only mounts while open, so it starts fresh each time.
 */
export function ClientForm({
  open,
  onOpenChange,
  workspaceId,
  client,
  onSaved,
}: ClientFormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{client ? "Edit client" : "New client"}</DialogTitle>
          <DialogDescription>
            {client
              ? "Update this client's details."
              : "Add a company you do work for."}
          </DialogDescription>
        </DialogHeader>
        <ClientFormBody
          workspaceId={workspaceId}
          client={client}
          onSaved={(saved) => {
            onOpenChange(false);
            onSaved?.(saved);
          }}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

export default ClientForm;
