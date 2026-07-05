import { getHermesRuntimeConfig } from "@/lib/hermes/manager";
import { resolveHermesUserId } from "@/lib/hermes/user";
import {
  readChatWorkspace,
  writeChatWorkspace,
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
  const workspace = await readChatWorkspace({
    dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
    userId: resolveHermesUserId({ request }),
  });
  return Response.json({ workspace });
}

export async function handleChatPut(request: Request, options: ChatRouteOptions = {}) {
  const body = await readJsonBody(request);
  const workspace = readWorkspacePayload(body);
  const saved = await writeChatWorkspace({
    dataDir: options.dataDir ?? getHermesRuntimeConfig().dataDir,
    userId: resolveHermesUserId({ request, body }),
    workspace,
    updatedAt: options.updatedAt,
  });
  return Response.json({ updatedAt: saved.updatedAt });
}

function readWorkspacePayload(body: unknown): unknown {
  if (!body || typeof body !== "object") {
    return body;
  }
  if ("workspace" in body) {
    return (body as { workspace?: unknown }).workspace;
  }
  if ("snapshot" in body) {
    return (body as { snapshot?: unknown }).snapshot;
  }
  return body;
}

async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
