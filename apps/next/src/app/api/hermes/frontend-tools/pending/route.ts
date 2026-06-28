import { frontendToolBroker } from "@/lib/frontend-tools/broker";
import { numberParam, resolveFrontendToolsUser } from "@/lib/frontend-tools/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const userId = resolveFrontendToolsUser(request);
  const waitMs = numberParam(request, "waitMs", 25_000, 30_000);
  const calls = await frontendToolBroker.takePendingCalls(userId, waitMs);
  return Response.json({ ok: true, calls });
}
