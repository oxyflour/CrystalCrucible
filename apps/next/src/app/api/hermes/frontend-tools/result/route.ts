import { frontendToolBroker } from "@/lib/frontend-tools/broker";
import { jsonError, readJsonBody, resolveFrontendToolsUser } from "@/lib/frontend-tools/http";
import type { FrontendToolResult } from "@/lib/frontend-tools/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body || typeof body !== "object" || typeof (body as { callId?: unknown }).callId !== "string") {
    return jsonError("Expected callId");
  }

  const userId = resolveFrontendToolsUser(request, body);
  const result = readResult(body);
  const accepted = frontendToolBroker.submitResult(userId, (body as { callId: string }).callId, result);
  if (!accepted) {
    return jsonError("Unknown frontend tool call", 404);
  }
  return Response.json({ ok: true });
}

function readResult(body: object): FrontendToolResult {
  if ((body as { ok?: unknown }).ok === false) {
    return { ok: false, error: String((body as { error?: unknown }).error ?? "Tool failed") };
  }
  return { ok: true, result: (body as { result?: unknown }).result };
}
