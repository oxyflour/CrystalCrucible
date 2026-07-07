import { HERMES_SESSION_HEADER } from "./user";

export type HermesAttachmentUploadResult = {
  type: "data";
  value: string;
  mimeType: string;
  metadata?: Record<string, unknown>;
};

type UploadOptions = {
  fetch?: typeof fetch;
  sessionId: string;
};

export async function uploadHermesAttachment(
  file: File,
  { fetch: fetchImpl = fetch, sessionId }: UploadOptions,
): Promise<HermesAttachmentUploadResult> {
  const form = new FormData();
  form.set("file", file);

  const response = await fetchImpl("/api/hermes/attachments", {
    method: "POST",
    headers: {
      [HERMES_SESSION_HEADER]: sessionId,
    },
    body: form,
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  return (await response.json()) as HermesAttachmentUploadResult;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (body && typeof body === "object" && typeof body.message === "string") {
      return body.message;
    }
  } catch {
    // Fall back to the status text below.
  }
  return response.statusText || "Attachment upload failed";
}
