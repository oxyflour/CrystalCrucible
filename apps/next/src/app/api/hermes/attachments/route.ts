import { processHermesAttachmentUpload, HermesAttachmentError } from "@/lib/hermes/attachments";
import { getHermesRuntimeConfig } from "@/lib/hermes/manager";
import {
  HermesSessionContextError,
  requireHermesSessionContext,
} from "@/lib/hermes/session-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AttachmentRouteOptions = {
  dataDir?: string;
};

export function POST(request: Request) {
  return handleAttachmentPost(request);
}

export async function handleAttachmentPost(request: Request, options: AttachmentRouteOptions = {}) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("invalid_form_data", "Expected multipart form data", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return jsonError("missing_file", "Expected a file field", 400);
  }

  try {
    const { sessionId, userId } = await requireHermesSessionContext({
      dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
      request,
    });
    const result = await processHermesAttachmentUpload({
      dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
      file,
      sessionId,
      userId,
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof HermesSessionContextError) {
      return jsonError("invalid_session", error.message, error.status);
    }
    if (error instanceof HermesAttachmentError) {
      return jsonError(error.code, error.message, error.status);
    }
    return jsonError("upload_failed", error instanceof Error ? error.message : "Upload failed", 500);
  }
}

function jsonError(error: string, message: string, status: number): Response {
  return Response.json({ error, message }, { status });
}
