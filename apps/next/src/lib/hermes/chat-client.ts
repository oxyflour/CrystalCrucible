import {
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import {
  getActiveChatWorkspaceSession,
  normalizeChatWorkspace,
  type ChatWorkspace,
} from "@/lib/chat-workspace";
import { HERMES_USER_HEADER } from "./user";

type ChatClientOptions = {
  fetch?: typeof fetch;
  userId: string;
};

export async function fetchHermesChatSnapshot({
  fetch: fetchImpl = fetch,
  userId,
}: ChatClientOptions): Promise<ChatSessionSnapshot> {
  const workspace = await fetchHermesChatWorkspace({ fetch: fetchImpl, userId });
  return getActiveChatWorkspaceSession(workspace).snapshot;
}

export async function fetchHermesChatWorkspace({
  fetch: fetchImpl = fetch,
  userId,
}: ChatClientOptions): Promise<ChatWorkspace> {
  const response = await fetchImpl("/api/hermes/chat", {
    headers: { [HERMES_USER_HEADER]: userId },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Failed to load chat session"));
  }

  const body = await response.json();
  return normalizeChatWorkspace(readWorkspacePayload(body));
}

export async function saveHermesChatSnapshot({
  fetch: fetchImpl = fetch,
  userId,
  snapshot,
}: ChatClientOptions & {
  snapshot: ChatSessionSnapshot;
}): Promise<{ updatedAt: string }> {
  return saveHermesChatWorkspace({
    fetch: fetchImpl,
    userId,
    workspace: normalizeChatWorkspace(snapshot),
  });
}

export async function saveHermesChatWorkspace({
  fetch: fetchImpl = fetch,
  userId,
  workspace,
}: ChatClientOptions & {
  workspace: ChatWorkspace;
}): Promise<{ updatedAt: string }> {
  const response = await fetchImpl("/api/hermes/chat", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      [HERMES_USER_HEADER]: userId,
    },
    body: JSON.stringify({ workspace }),
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Failed to save chat session"));
  }

  const body = await response.json();
  return {
    updatedAt:
      body && typeof body === "object" && typeof body.updatedAt === "string"
        ? body.updatedAt
        : "",
  };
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

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json();
    if (body && typeof body === "object" && typeof body.error === "string") {
      return body.error;
    }
  } catch {
    // Fall back below.
  }
  return response.statusText || fallback;
}
