import {
  createDefaultChatSessionSnapshot,
  normalizeChatSessionSnapshot,
  type ChatSessionSnapshot,
} from "./chat-session";
import {
  createChatWorkspaceSession,
  createDefaultChatWorkspace,
  normalizeChatWorkspace,
  type ChatWorkspace,
} from "./chat-workspace";

export function isChatSessionSnapshotContentEqual(
  left: ChatSessionSnapshot,
  right: ChatSessionSnapshot,
): boolean {
  const normalizedLeft = normalizeChatSessionSnapshot(left);
  const normalizedRight = normalizeChatSessionSnapshot(right);
  return (
    normalizedLeft.activeBranchId === normalizedRight.activeBranchId
    && normalizedLeft.branchCounter === normalizedRight.branchCounter
    && JSON.stringify(normalizedLeft.branches) === JSON.stringify(normalizedRight.branches)
  );
}

export function addChatWorkspaceSession(
  workspace: ChatWorkspace,
  updatedAt = new Date().toISOString(),
): ChatWorkspace {
  const normalized = normalizeChatWorkspace(workspace);
  const session = createChatWorkspaceSession({
    snapshot: createDefaultChatSessionSnapshot(updatedAt),
    createdAt: updatedAt,
    updatedAt,
  });
  return normalizeChatWorkspace({
    ...normalized,
    activeSessionId: session.id,
    sessions: [session, ...normalized.sessions],
    updatedAt,
  });
}

export function selectChatWorkspaceSession(
  workspace: ChatWorkspace,
  sessionId: string,
): ChatWorkspace {
  const normalized = normalizeChatWorkspace(workspace);
  if (!normalized.sessions.some((session) => session.id === sessionId)) {
    return normalized;
  }
  return { ...normalized, activeSessionId: sessionId };
}

export function removeChatWorkspaceSession(
  workspace: ChatWorkspace,
  sessionId: string,
  updatedAt = new Date().toISOString(),
): ChatWorkspace {
  const normalized = normalizeChatWorkspace(workspace);
  const sessions = normalized.sessions.filter((session) => session.id !== sessionId);
  if (sessions.length === normalized.sessions.length) {
    return normalized;
  }
  if (sessions.length === 0) {
    return createDefaultChatWorkspace(updatedAt);
  }
  return normalizeChatWorkspace({
    ...normalized,
    activeSessionId: normalized.activeSessionId === sessionId ? sessions[0].id : normalized.activeSessionId,
    sessions,
  });
}

export function replaceChatWorkspaceSessionSnapshot(
  workspace: ChatWorkspace,
  sessionId: string,
  snapshot: ChatSessionSnapshot,
  updatedAt = new Date().toISOString(),
): ChatWorkspace {
  const normalized = normalizeChatWorkspace(workspace);
  const nextSnapshot = normalizeChatSessionSnapshot({ ...snapshot, updatedAt });
  let didReplace = false;
  const sessions = normalized.sessions.map((session) => {
    if (session.id !== sessionId) {
      return session;
    }
    didReplace = true;
    return createChatWorkspaceSession({
      id: session.id,
      snapshot: nextSnapshot,
      createdAt: session.createdAt,
      updatedAt,
    });
  });
  return didReplace ? normalizeChatWorkspace({ ...normalized, sessions, updatedAt }) : normalized;
}
