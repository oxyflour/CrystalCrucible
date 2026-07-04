import {
  normalizeChatSessionSnapshot,
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import { HERMES_USER_HEADER } from "./user";

type ChatClientOptions = {
  fetch?: typeof fetch;
  userId: string;
};

export async function fetchHermesChatSnapshot({
  fetch: fetchImpl = fetch,
  userId,
}: ChatClientOptions): Promise<ChatSessionSnapshot> {
  const response = await fetchImpl("/api/hermes/chat", {
    headers: { [HERMES_USER_HEADER]: userId },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Failed to load chat session"));
  }

  const body = await response.json();
  return normalizeChatSessionSnapshot(
    body && typeof body === "object" && "snapshot" in body
      ? (body as { snapshot?: unknown }).snapshot
      : body,
  );
}

export async function saveHermesChatSnapshot({
  fetch: fetchImpl = fetch,
  userId,
  snapshot,
}: ChatClientOptions & {
  snapshot: ChatSessionSnapshot;
}): Promise<{ updatedAt: string }> {
  const response = await fetchImpl("/api/hermes/chat", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      [HERMES_USER_HEADER]: userId,
    },
    body: JSON.stringify({ snapshot }),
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
