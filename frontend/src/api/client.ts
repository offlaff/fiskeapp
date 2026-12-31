export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  // For a form: what is wrong with each field.
  readonly fields: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields: Record<string, string> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

async function send(
  method: Method,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  // The browser sets the type itself for a form with a photo.
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      signal,
      headers:
        body === undefined || isForm
          ? undefined
          : { "Content-Type": "application/json" },
      body: body === undefined || isForm ? body : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      0,
      "offline",
      "Fikk ikke kontakt med serveren. Sjekk dekningen og prøv igjen.",
    );
  }

  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const error = (
      data as {
        error?: {
          code: string;
          message: string;
          fields?: Record<string, string>;
        };
      } | null
    )?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "unknown",
      error?.message ?? "Noe gikk galt. Prøv igjen.",
      error?.fields,
    );
  }
  return response;
}

export async function api<T = void>(
  ...request: Parameters<typeof send>
): Promise<T> {
  const response = await send(...request);
  return (
    response.status === 204 ? undefined : await response.json().catch(() => null)
  ) as T;
}

export async function apiFile(...request: Parameters<typeof send>) {
  const response = await send(...request);
  try {
    return await response.blob();
  } catch {
    throw new ApiError(0, "offline", "Nedlastingen ble avbrutt. Prøv igjen.");
  }
}

export function saveFile(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function getMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Noe gikk galt. Prøv igjen.";
}
