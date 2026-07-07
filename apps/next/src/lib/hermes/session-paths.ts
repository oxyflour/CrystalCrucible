import path from "node:path";
import { slugifyUserId } from "./session-id";

export function getHermesUserHomeDir(dataDir: string, userId: string): string {
  return path.join(dataDir, slugifyUserId(userId));
}

export function getHermesSessionDir(dataDir: string, userId: string, sessionId: string): string {
  return path.join(getHermesUserHomeDir(dataDir, userId), "sessions", safeSessionId(sessionId));
}

export function getHermesSessionAttachmentsDir(
  dataDir: string,
  userId: string,
  sessionId: string,
): string {
  return path.join(getHermesSessionDir(dataDir, userId, sessionId), "attachments");
}

export function getHermesSessionAttachmentDir(
  dataDir: string,
  userId: string,
  sessionId: string,
  attachmentId: string,
): string {
  return path.join(getHermesSessionAttachmentsDir(dataDir, userId, sessionId), attachmentId);
}

export function getLegacyHermesAttachmentDir(
  dataDir: string,
  userId: string,
  attachmentId: string,
): string {
  return path.join(getHermesUserHomeDir(dataDir, userId), "attachments", attachmentId);
}

function safeSessionId(sessionId: string): string {
  const safe = sessionId.replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim().slice(0, 160);
  return safe || "session";
}
