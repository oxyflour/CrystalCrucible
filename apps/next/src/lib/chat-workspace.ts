import {
  MAIN_BRANCH_ID,
  createDefaultChatSessionSnapshot,
  normalizeChatSessionSnapshot,
  type ChatSessionBranch,
  type ChatSessionMessage,
  type ChatSessionSnapshot,
} from "./chat-session";

export const NEW_CHAT_SESSION_TITLE = "New Session";

export type ChatWorkspaceSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  snapshot: ChatSessionSnapshot;
};

export type ChatWorkspace = {
  version: 2;
  activeSessionId: string;
  sessions: ChatWorkspaceSession[];
  updatedAt: string;
};

export function createDefaultChatWorkspace(updatedAt = new Date().toISOString()): ChatWorkspace {
  const session = createChatWorkspaceSession({
    snapshot: createDefaultChatSessionSnapshot(updatedAt),
    createdAt: updatedAt,
    updatedAt,
  });
  return {
    version: 2,
    activeSessionId: session.id,
    sessions: [session],
    updatedAt,
  };
}

export function createChatWorkspaceSession({
  id = createSessionId(),
  snapshot = createDefaultChatSessionSnapshot(),
  createdAt = snapshot.updatedAt,
  updatedAt = snapshot.updatedAt,
}: {
  id?: string;
  snapshot?: ChatSessionSnapshot;
  createdAt?: string;
  updatedAt?: string;
} = {}): ChatWorkspaceSession {
  const normalizedSnapshot = normalizeChatSessionSnapshot(snapshot);
  return {
    id,
    title: deriveChatWorkspaceSessionTitle(normalizedSnapshot),
    createdAt,
    updatedAt,
    snapshot: normalizedSnapshot,
  };
}

export function normalizeChatWorkspace(value: unknown): ChatWorkspace {
  if (isRecord(value) && value.version === 2) {
    return normalizeVersion2Workspace(value);
  }
  if (isRecord(value) && value.version === 1) {
    return migrateLegacySnapshot(value);
  }
  return createDefaultChatWorkspace();
}

export function deriveChatWorkspaceSessionTitle(snapshot: ChatSessionSnapshot): string {
  const normalized = normalizeChatSessionSnapshot(snapshot);
  const main = normalized.branches.find((branch) => branch.id === MAIN_BRANCH_ID);
  const mainTitle = main ? deriveTitleFromBranch(main) : "";
  if (mainTitle) {
    return mainTitle;
  }

  const fallbackBranches = [...normalized.branches]
    .filter((branch) => branch.id !== MAIN_BRANCH_ID)
    .sort((left, right) => left.createdAt - right.createdAt);
  for (const branch of fallbackBranches) {
    const title = deriveTitleFromBranch(branch);
    if (title) {
      return title;
    }
  }

  return NEW_CHAT_SESSION_TITLE;
}

export function getActiveChatWorkspaceSession(workspace: ChatWorkspace): ChatWorkspaceSession {
  const normalized = normalizeChatWorkspace(workspace);
  return (
    normalized.sessions.find((session) => session.id === normalized.activeSessionId)
    ?? normalized.sessions[0]
  );
}

function normalizeVersion2Workspace(value: Record<string, unknown>): ChatWorkspace {
  const fallbackUpdatedAt = readString(value.updatedAt) ?? new Date().toISOString();
  const seenIds = new Set<string>();
  const sessions = (Array.isArray(value.sessions) ? value.sessions : [])
    .map((session) => normalizeWorkspaceSession(session, fallbackUpdatedAt))
    .filter((session): session is ChatWorkspaceSession => {
      if (!session || seenIds.has(session.id)) {
        return false;
      }
      seenIds.add(session.id);
      return true;
    })
    .sort(compareSessionsByUpdatedAt);

  if (sessions.length === 0) {
    return createDefaultChatWorkspace(fallbackUpdatedAt);
  }

  const requestedActiveSessionId = readString(value.activeSessionId);
  const activeSessionId =
    requestedActiveSessionId
    && sessions.some((session) => session.id === requestedActiveSessionId)
      ? requestedActiveSessionId
      : sessions[0].id;

  return {
    version: 2,
    activeSessionId,
    sessions,
    updatedAt: sessions[0].updatedAt,
  };
}

function normalizeWorkspaceSession(
  value: unknown,
  fallbackUpdatedAt: string,
): ChatWorkspaceSession | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = readString(value.id);
  if (!id) {
    return null;
  }
  const snapshot = normalizeChatSessionSnapshot(value.snapshot);
  const updatedAt = readString(value.updatedAt) ?? snapshot.updatedAt ?? fallbackUpdatedAt;
  return createChatWorkspaceSession({
    id,
    snapshot,
    createdAt: readString(value.createdAt) ?? updatedAt,
    updatedAt,
  });
}

function migrateLegacySnapshot(value: Record<string, unknown>): ChatWorkspace {
  const snapshot = normalizeChatSessionSnapshot(value);
  const session = createChatWorkspaceSession({
    snapshot,
    createdAt: snapshot.updatedAt,
    updatedAt: snapshot.updatedAt,
  });
  return {
    version: 2,
    activeSessionId: session.id,
    sessions: [session],
    updatedAt: session.updatedAt,
  };
}

function deriveTitleFromBranch(branch: ChatSessionBranch): string {
  for (const message of branch.messages) {
    if (message.role !== "user") {
      continue;
    }
    const title = collapseTitle(readMessageText(message));
    if (title) {
      return title;
    }
  }
  return "";
}

function readMessageText(message: ChatSessionMessage): string {
  if (typeof message.content === "string") {
    return message.content;
  }
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      const text = readTextPart(part);
      if (text) {
        return text;
      }
    }
  }
  return readTextPart(message.content);
}

function readTextPart(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (isRecord(value)) {
    return readString(value.text) ?? readString(value.content) ?? "";
  }
  return "";
}

function collapseTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function compareSessionsByUpdatedAt(left: ChatWorkspaceSession, right: ChatWorkspaceSession): number {
  const delta = readTime(right.updatedAt) - readTime(left.updatedAt);
  return delta === 0 ? right.id.localeCompare(left.id) : delta;
}

function readTime(value: string): number {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function createSessionId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `session-${Math.random().toString(36).slice(2)}`;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
