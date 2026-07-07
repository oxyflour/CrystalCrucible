import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  getHermesSessionAttachmentDir,
  getLegacyHermesAttachmentDir,
} from "./session-paths";

export function safeHermesAttachmentFilename(filename: string): string {
  const base = path.basename(filename.replaceAll("\\", "/"));
  const safe = base.replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim().slice(0, 120);
  return safe || "attachment";
}

export async function readHermesAttachmentBuffer({
  dataDir,
  userId,
  sessionId,
  attachmentId,
  filename,
}: {
  dataDir: string;
  userId: string;
  sessionId: string;
  attachmentId: string;
  filename: string;
}): Promise<Buffer> {
  const safeFilename = safeHermesAttachmentFilename(filename);
  const paths = [
    path.join(getHermesSessionAttachmentDir(dataDir, userId, sessionId, attachmentId), safeFilename),
    path.join(getLegacyHermesAttachmentDir(dataDir, userId, attachmentId), safeFilename),
  ];

  for (const filePath of paths) {
    try {
      return await readFile(filePath);
    } catch {
      continue;
    }
  }

  throw new Error("Attachment file not found");
}

export async function readHermesExtractedText({
  dataDir,
  userId,
  sessionId,
  attachmentId,
}: {
  dataDir: string;
  userId: string;
  sessionId: string;
  attachmentId: string;
}): Promise<string | null> {
  if (!/^[a-zA-Z0-9_-]+$/.test(attachmentId)) {
    return null;
  }

  for (const filePath of [
    path.join(getHermesSessionAttachmentDir(dataDir, userId, sessionId, attachmentId), "extracted.txt"),
    path.join(getLegacyHermesAttachmentDir(dataDir, userId, attachmentId), "extracted.txt"),
  ]) {
    try {
      return await readFile(filePath, "utf8");
    } catch {
      continue;
    }
  }

  return null;
}
