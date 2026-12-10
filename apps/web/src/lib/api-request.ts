import { API_BASE_URL } from "@/constants/urls";

export type FieldError = { field: string; message: string };

/**
 * Thrown for every non-ok response from the API. `message` is the server's own
 * sentence, so `userMessage(error, "save the client")` reads it correctly.
 * Field-level validation failures (code VAL_001) arrive in `fieldErrors`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly fieldErrors: FieldError[];

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors: FieldError[] = [],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }

  /** The message for one field, if the server reported one. */
  fieldMessage(field: string): string | undefined {
    return this.fieldErrors.find((e) => e.field === field)?.message;
  }
}

type ErrorEnvelope = {
  error?: {
    message?: string;
    code?: string;
    errors?: FieldError[];
  };
};

export async function toApiError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => ({}))) as ErrorEnvelope;
  const err = body?.error;
  return new ApiError(
    err?.message || `Request failed with status ${response.status}`,
    response.status,
    err?.code,
    Array.isArray(err?.errors) ? err.errors : [],
  );
}

export function buildQuery(
  params: Record<string, string | boolean | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === false) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** JSON request to the API. Always sends cookies; throws ApiError when not ok. */
export async function apiRequest<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    ...(init.body !== undefined
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(init.body),
        }
      : {}),
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as T;
}

/**
 * For callers that already consumed the body as text (the typed RPC client
 * paths). A standard error envelope becomes an ApiError so field errors
 * survive; anything else stays a plain Error carrying the text.
 */
export function errorFromResponseText(status: number, text: string): Error {
  try {
    const body = JSON.parse(text) as ErrorEnvelope;
    const err = body?.error;
    if (err && typeof err === "object") {
      return new ApiError(
        err.message || `Request failed with status ${status}`,
        status,
        err.code,
        Array.isArray(err.errors) ? err.errors : [],
      );
    }
  } catch {
    // not JSON: fall through
  }
  return new Error(text);
}
