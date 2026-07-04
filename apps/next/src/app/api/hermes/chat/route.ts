import { getHermesRuntimeConfig } from "@/lib/hermes/manager";
import { resolveHermesUserId } from "@/lib/hermes/user";
import {
  readChatSessionSnapshot,
  writeChatSessionSnapshot,
} from "@/lib/hermes/chat-session-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatRouteOptions = {
  dataDir?: string;
  updatedAt?: string;
};

export function GET(request: Request) {
  return handleChatGet(request);
}

export function PUT(request: Request) {
  return handleChatPut(request);
}

export async function handleChatGet(request: Request, options: ChatRouteOptions = {}) {
  const snapshot = await readChatSessionSnapshot({
    dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
    userId: resolveHermesUserId({ request }),
  });
  return Response.json({ snapshot });
}

export async function handleChatPut(request: Request, options: ChatRouteOptions = {}) {
  const body = await readJsonBody(request);
  const snapshot = body && typeof body === "object" && "snapshot" in body
    ? (body as { snapshot?: unknown }).snapshot
    : body;
  const saved = await writeChatSessionSnapshot({
    dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
    userId: resolveHermesUserId({ request, body }),
    snapshot,
    updatedAt: options.updatedAt,
  });
  return Response.json({ updatedAt: saved.updatedAt });
}

async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
