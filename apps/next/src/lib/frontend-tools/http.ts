import { frontendToolBroker } from "./broker";
import { resolveHermesUserId } from "@/lib/hermes/user";

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export function resolveFrontendToolsUser(request: Request, body?: unknown): string {
  return resolveHermesUserId({ request, body });
}

export function jsonError(message: string, status = 400): Response {
  return Response.json({ ok: false, error: message }, { status });
}

export async function requireMcpToken(request: Request, body?: unknown) {
  const url = new URL(request.url);
  const userId = resolveHermesUserId({ request, body });
  const auth = request.headers.get("authorization") ?? "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const token =
    request.headers.get("x-hermes-frontend-tools-token") ||
    bearer ||
    url.searchParams.get("token") ||
    "";

  if (!frontendToolBroker.verifyMcpToken(userId, token)) {
    return { ok: false as const, response: jsonError("Invalid MCP token", 401) };
  }
  return { ok: true as const, userId };
}

export function numberParam(request: Request, name: string, fallback: number, max: number): number {
  const raw = new URL(request.url).searchParams.get(name);
  const value = raw ? Number.parseInt(raw, 10) : fallback;
  return Number.isFinite(value) && value >= 0 ? Math.min(value, max) : fallback;
}
