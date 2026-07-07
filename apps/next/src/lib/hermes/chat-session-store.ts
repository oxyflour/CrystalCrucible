import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  sanitizeChatSessionSnapshotForPersistence,
  type ChatSessionBranch,
  type ChatSessionMessage,
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import {
  createDefaultChatWorkspace,
  getActiveChatWorkspaceSession,
  normalizeChatWorkspace,
  type ChatWorkspace,
} from "@/lib/chat-workspace";
import {
  readHermesAttachmentBuffer,
  safeHermesAttachmentFilename,
} from "./attachment-storage";
import { getHermesSessionDir } from "./session-paths";
import { syncSessionsForUser } from "./session-registry";
import { slugifyUserId } from "./session-id";

type StoreOptions = {
  dataDir: string;
  userId: string;
};

type WriteOptions = StoreOptions & {
  snapshot: unknown;
  updatedAt?: string;
};

type WriteWorkspaceOptions = StoreOptions & {
  workspace: unknown;
  updatedAt?: string;
};

export function chatSessionFilePath(dataDir: string, userId: string): string {
  return path.join(dataDir, slugifyUserId(userId), "chat", "session.json");
}

export async function readChatSessionSnapshot({
  dataDir,
  userId,
}: StoreOptions): Promise<ChatSessionSnapshot> {
  const workspace = await readChatWorkspace({ dataDir, userId });
  return getActiveChatWorkspaceSession(workspace).snapshot;
}

export async function readChatWorkspace({
  dataDir,
  userId,
}: StoreOptions): Promise<ChatWorkspace> {
  const filePath = chatSessionFilePath(dataDir, userId);
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    const workspace = normalizeChatWorkspace(parsed);
    await syncSessionsForUser({
      dataDir,
      userId,
      sessionIds: workspace.sessions.map((session) => session.id),
    });
    if (!isPersistedWorkspace(parsed)) {
      await persistChatWorkspace({
        dataDir,
        userId,
        workspace,
        updatedAt: workspace.updatedAt,
      });
    }
    return hydrateChatWorkspace({ dataDir, userId, workspace });
  } catch {
    const workspace = createDefaultChatWorkspace();
    await persistChatWorkspace({
      dataDir,
      userId,
      workspace,
      updatedAt: workspace.updatedAt,
    });
    await syncSessionsForUser({
      dataDir,
      userId,
      sessionIds: workspace.sessions.map((session) => session.id),
      updatedAt: workspace.updatedAt,
    });
    return workspace;
  }
}

export async function writeChatSessionSnapshot({
  dataDir,
  userId,
  snapshot,
  updatedAt = new Date().toISOString(),
}: WriteOptions): Promise<ChatSessionSnapshot> {
  const saved = await writeChatWorkspace({
    dataDir,
    userId,
    workspace: snapshot,
    updatedAt,
  });
  return getActiveChatWorkspaceSession(saved).snapshot;
}

export async function writeChatWorkspace({
  dataDir,
  userId,
  workspace,
  updatedAt = new Date().toISOString(),
}: WriteWorkspaceOptions): Promise<ChatWorkspace> {
  const normalized = normalizeChatWorkspace(workspace);
  const persisted = await persistChatWorkspace({
    dataDir,
    userId,
    workspace: normalized,
    updatedAt,
  });
  const removedSessionIds = await syncSessionsForUser({
    dataDir,
    userId,
    sessionIds: persisted.sessions.map((session) => session.id),
    updatedAt: persisted.updatedAt,
  });
  await Promise.all(removedSessionIds.map((sessionId) => removeSessionData(dataDir, userId, sessionId)));
  return persisted;
}

function sanitizeChatWorkspaceForPersistence(workspace: ChatWorkspace): ChatWorkspace {
  return {
    ...workspace,
    sessions: workspace.sessions.map((session) => ({
      ...session,
      snapshot: sanitizeChatSessionSnapshotForPersistence(session.snapshot),
    })),
  };
}

async function hydrateChatWorkspace({
  dataDir,
  userId,
  workspace,
}: StoreOptions & { workspace: ChatWorkspace }): Promise<ChatWorkspace> {
  const sessions = await Promise.all(
    workspace.sessions.map(async (session) => ({
      ...session,
      snapshot: await hydrateChatSessionSnapshot({
        dataDir,
        userId,
        sessionId: session.id,
        snapshot: session.snapshot,
      }),
    })),
  );
  return { ...workspace, sessions };
}

async function hydrateChatSessionSnapshot({
  dataDir,
  userId,
  sessionId,
  snapshot,
}: StoreOptions & { sessionId: string; snapshot: ChatSessionSnapshot }): Promise<ChatSessionSnapshot> {
  const branches = await Promise.all(
    snapshot.branches.map(async (branch): Promise<ChatSessionBranch> => ({
      ...branch,
      messages: await Promise.all(
        branch.messages.map((message) => hydrateMessage({ dataDir, userId, sessionId, message })),
      ),
    })),
  );
  return { ...snapshot, branches };
}

async function hydrateMessage({
  dataDir,
  userId,
  sessionId,
  message,
}: StoreOptions & { sessionId: string; message: ChatSessionMessage }): Promise<ChatSessionMessage> {
  if (!Array.isArray(message.content)) {
    return structuredClone(message);
  }
  return {
    ...structuredClone(message),
    content: await Promise.all(
      message.content.map((part) => hydrateAttachmentPart({ dataDir, userId, sessionId, part })),
    ),
  };
}

async function hydrateAttachmentPart({
  dataDir,
  userId,
  sessionId,
  part,
}: StoreOptions & { sessionId: string; part: unknown }): Promise<unknown> {
  if (!isRecord(part) || !isRecord(part.source) || part.source.type !== "attachment") {
    return structuredClone(part);
  }

  const source = part.source;
  const metadata = isRecord(part.metadata) ? part.metadata : {};
  const attachmentId = readString(source.attachmentId) ?? readString(metadata.attachmentId);
  const filename = readString(source.filename) ?? readString(metadata.filename);
  const mimeType =
    readString(source.mimeType)
    ?? readString(metadata.originalMimeType)
    ?? readString(metadata.mimeType);
  if (!attachmentId || !filename || !mimeType || !/^[a-zA-Z0-9_-]+$/.test(attachmentId)) {
    return structuredClone(part);
  }

  try {
    const buffer = await readHermesAttachmentBuffer({
      dataDir,
      userId,
      sessionId,
      attachmentId,
      filename,
    });
    return {
      ...structuredClone(part),
      source: {
        type: "data",
        value: buffer.toString("base64"),
        mimeType,
      },
      metadata: {
        ...metadata,
        attachmentId,
        filename,
        originalMimeType: mimeType,
      },
    };
  } catch {
    return structuredClone(part);
  }
}

function safeFilename(filename: string): string {
  return safeHermesAttachmentFilename(filename);
}

async function persistChatWorkspace({
  dataDir,
  userId,
  workspace,
  updatedAt,
}: StoreOptions & { workspace: ChatWorkspace; updatedAt: string }): Promise<ChatWorkspace> {
  const filePath = chatSessionFilePath(dataDir, userId);
  const dir = path.dirname(filePath);
  const persisted = sanitizeChatWorkspaceForPersistence({ ...workspace, updatedAt });
  const tempPath = path.join(dir, `.session-${process.pid}-${randomUUID()}.tmp`);

  await mkdir(dir, { recursive: true });
  await writeFile(tempPath, `${JSON.stringify(persisted, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
  return persisted;
}

function isPersistedWorkspace(value: unknown): value is ChatWorkspace {
  return isRecord(value) && value.version === 2;
}

async function removeSessionData(dataDir: string, userId: string, sessionId: string): Promise<void> {
  await rm(getHermesSessionDir(dataDir, userId, sessionId), { recursive: true, force: true });
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
