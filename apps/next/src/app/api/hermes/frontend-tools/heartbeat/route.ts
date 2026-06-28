import { frontendToolBroker } from "@/lib/frontend-tools/broker";
import { readJsonBody, resolveFrontendToolsUser } from "@/lib/frontend-tools/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const userId = resolveFrontendToolsUser(request, body);
  const toolNames =
    body && typeof body === "object" && Array.isArray((body as { toolNames?: unknown }).toolNames)
      ? ((body as { toolNames: string[] }).toolNames)
      : [];

  return Response.json({ ok: true, ...frontendToolBroker.heartbeat(userId, toolNames) });
}
