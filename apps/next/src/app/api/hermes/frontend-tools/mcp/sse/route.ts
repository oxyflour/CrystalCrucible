import {
  createFrontendToolsMcpSseResponse,
  postFrontendToolsMcpSseMessage,
} from "@/lib/frontend-tools/mcp-sse";
import { readJsonBody, requireMcpToken } from "@/lib/frontend-tools/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireMcpToken(request);
  if (!auth.ok) {
    return auth.response;
  }
  return createFrontendToolsMcpSseResponse(auth.userId);
}

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const auth = await requireMcpToken(request, body);
  if (!auth.ok) {
    return auth.response;
  }
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  return postFrontendToolsMcpSseMessage(auth.userId, sessionId, body, request);
}
