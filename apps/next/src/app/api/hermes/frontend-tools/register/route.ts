import { frontendToolBroker } from "@/lib/frontend-tools/broker";
import { jsonError, readJsonBody, resolveFrontendToolsUser } from "@/lib/frontend-tools/http";
import type { FrontendToolDefinition } from "@/lib/frontend-tools/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const tools = readTools(body);
  if (!tools) {
    return jsonError("Expected a tool or tools array");
  }

  try {
    const userId = resolveFrontendToolsUser(request, body);
    const replace = Boolean((body as { replace?: unknown }).replace);
    const result = replace
      ? frontendToolBroker.replaceTools(userId, tools)
      : frontendToolBroker.registerTools(userId, tools);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Invalid frontend tool");
  }
}

function readTools(body: unknown): FrontendToolDefinition[] | null {
  if (!body || typeof body !== "object") {
    return null;
  }
  if ("tools" in body && Array.isArray(body.tools)) {
    return body.tools as FrontendToolDefinition[];
  }
  if ("tool" in body && body.tool && typeof body.tool === "object") {
    return [body.tool as FrontendToolDefinition];
  }
  return null;
}
