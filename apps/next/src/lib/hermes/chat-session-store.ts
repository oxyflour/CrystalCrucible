import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createDefaultChatSessionSnapshot,
  normalizeChatSessionSnapshot,
  sanitizeChatSessionSnapshotForPersistence,
  type ChatSessionBranch,
  type ChatSessionMessage,
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import { slugifyUserId } from "./session-id";

type StoreOptions = {
  dataDir: string;
  userId: string;
};

type WriteOptions = StoreOptions & {
  snapshot: unknown;
  updatedAt?: string;
};

export function chatSessionFilePath(dataDir: string, userId: string): string {
  return path.join(dataDir, slugifyUserId(userId), "chat", "session.json");
}

export async function readChatSessionSnapshot({
  dataDir,
  userId,
}: StoreOptions): Promise<ChatSessionSnapshot> {
  try {
    const raw = await readFile(chatSessionFilePath(dataDir, userId), "utf8");
    const snapshot = normalizeChatSessionSnapshot(JSON.parse(raw));
    return hydrateChatSessionSnapshot({ dataDir, userId, snapshot });
  } catch {
    return createDefaultChatSessionSnapshot();
  }
}

export async function writeChatSessionSnapshot({
  dataDir,
  userId,
  snapshot,
  updatedAt = new Date().toISOString(),
}: WriteOptions): Promise<ChatSessionSnapshot> {
  const filePath = chatSessionFilePath(dataDir, userId);
  const dir = path.dirname(filePath);
  const snapshotWithUpdatedAt =
    snapshot && typeof snapshot === "object" ? { ...snapshot, updatedAt } : { updatedAt };
  const persisted = sanitizeChatSessionSnapshotForPersistence(
    normalizeChatSessionSnapshot(snapshotWithUpdatedAt),
  );
  const tempPath = path.join(dir, `.session-${process.pid}-${randomUUID()}.tmp`);

  await mkdir(dir, { recursive: true });
  await writeFile(tempPath, `${JSON.stringify(persisted, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
  return persisted;
}

async function hydrateChatSessionSnapshot({
  dataDir,
  userId,
  snapshot,
}: StoreOptions & { snapshot: ChatSessionSnapshot }): Promise<ChatSessionSnapshot> {
  const branches = await Promise.all(
    snapshot.branches.map(async (branch): Promise<ChatSessionBranch> => ({
      ...branch,
      messages: await Promise.all(
        branch.messages.map((message) => hydrateMessage({ dataDir, userId, message })),
      ),
    })),
  );
  return { ...snapshot, branches };
}

async function hydrateMessage({
  dataDir,
  userId,
  message,
}: StoreOptions & { message: ChatSessionMessage }): Promise<ChatSessionMessage> {
  if (!Array.isArray(message.content)) {
    return structuredClone(message);
  }
  return {
    ...structuredClone(message),
    content: await Promise.all(
      message.content.map((part) => hydrateAttachmentPart({ dataDir, userId, part })),
    ),
  };
}

async function hydrateAttachmentPart({
  dataDir,
  userId,
  part,
}: StoreOptions & { part: unknown }): Promise<unknown> {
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
    const buffer = await readFile(
      path.join(dataDir, slugifyUserId(userId), "attachments", attachmentId, safeFilename(filename)),
    );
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
  return path.basename(filename.replaceAll("\\", "/"));
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
