import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  HERMES_ATTACHMENT_ACCEPT,
  HERMES_ATTACHMENT_MAX_SIZE,
} from "./attachment-config";
import {
  readHermesAttachmentBuffer,
  readHermesExtractedText,
  safeHermesAttachmentFilename,
} from "./attachment-storage";
import {
  extractHermesAttachmentText,
  isSupportedHermesAttachmentMimeType,
  resolveHermesAttachmentMimeType,
} from "./attachment-content";
import {
  getHermesSessionAttachmentDir,
} from "./session-paths";

export { HERMES_ATTACHMENT_ACCEPT, HERMES_ATTACHMENT_MAX_SIZE };

type AttachmentMetadata = {
  attachmentId: string;
  filename: string;
  originalMimeType: string;
  extractedText?: boolean;
};

export type HermesAttachmentUploadResult = {
  type: "data";
  value: string;
  mimeType: string;
  metadata: AttachmentMetadata;
};

export class HermesAttachmentError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HermesAttachmentError";
  }
}

export async function processHermesAttachmentUpload({
  dataDir,
  file,
  sessionId,
  userId,
}: {
  dataDir: string;
  file: File;
  sessionId: string;
  userId: string;
}): Promise<HermesAttachmentUploadResult> {
  if (file.size > HERMES_ATTACHMENT_MAX_SIZE) {
    throw new HermesAttachmentError(413, "file_too_large", "File exceeds the 10MB upload limit");
  }

  const filename = sanitizeFilename(file.name);
  const mimeType = resolveHermesAttachmentMimeType(file);
  if (!isSupportedHermesAttachmentMimeType(mimeType)) {
    throw new HermesAttachmentError(415, "unsupported_file_type", "Unsupported file type");
  }

  const attachmentId = randomUUID();
  const attachmentDir = getHermesSessionAttachmentDir(dataDir, userId, sessionId, attachmentId);
  await mkdir(attachmentDir, { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(attachmentDir, filename), buffer);

  const metadata: AttachmentMetadata = {
    attachmentId,
    filename,
    originalMimeType: mimeType,
  };

  const extractedText = extractHermesAttachmentText(buffer, mimeType);
  if (extractedText !== null) {
    await writeFile(path.join(attachmentDir, "extracted.txt"), extractedText, "utf8");
    metadata.extractedText = true;
  }

  return {
    type: "data",
    value: buffer.toString("base64"),
    mimeType,
    metadata,
  };
}

export async function normalizeCopilotRunAttachments({
  body,
  dataDir,
  sessionId,
  userId,
}: {
  body: any;
  dataDir: string;
  sessionId: string;
  userId: string;
}): Promise<any> {
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) {
    return body;
  }

  const messages = await Promise.all(
    body.messages.map(async (message: any) => {
      if (message?.role !== "user" || !Array.isArray(message.content)) {
        return message;
      }
      return {
        ...message,
        content: await normalizeContentParts({
          parts: message.content,
          dataDir,
          sessionId,
          userId,
        }),
      };
    }),
  );

  return { ...body, messages };
}

async function normalizeContentParts({
  parts,
  dataDir,
  sessionId,
  userId,
}: {
  parts: any[];
  dataDir: string;
  sessionId: string;
  userId: string;
}) {
  const normalized = [];
  for (const part of parts) {
    const hydratedPart = await hydratePersistedAttachmentReference({
      part,
      dataDir,
      sessionId,
      userId,
    });
    if (hydratedPart?.type !== "document") {
      normalized.push(hydratedPart);
      continue;
    }

    const metadata = readPartMetadata(hydratedPart);
    const text = metadata?.attachmentId
      ? await readHermesExtractedText({
        dataDir,
        userId,
        sessionId,
        attachmentId: metadata.attachmentId,
      })
      : null;
    normalized.push({
      type: "text",
      text: formatAttachedText(metadata?.filename, text),
    });
  }
  return normalized;
}

async function hydratePersistedAttachmentReference({
  part,
  dataDir,
  sessionId,
  userId,
}: {
  part: any;
  dataDir: string;
  sessionId: string;
  userId: string;
}) {
  if (part?.source?.type !== "attachment") {
    return part;
  }

  const metadata = readPartMetadata(part);
  const mimeType = metadata?.originalMimeType ?? part.source.mimeType;
  if (!metadata?.attachmentId || !metadata.filename || !mimeType) {
    return part;
  }

  try {
    const buffer = await readHermesAttachmentBuffer({
      dataDir,
      userId,
      sessionId,
      attachmentId: metadata.attachmentId,
      filename: metadata.filename,
    });
    return {
      ...part,
      source: {
        type: "data",
        value: buffer.toString("base64"),
        mimeType,
      },
      metadata: {
        attachmentId: metadata.attachmentId,
        filename: metadata.filename,
        originalMimeType: mimeType,
      },
    };
  } catch {
    return part;
  }
}

function formatAttachedText(filename: string | undefined, text: string | null): string {
  const label = filename ? `Attached file "${filename}"` : "Attached file";
  return text?.trim()
    ? `${label}:\n\n${text.trim()}`
    : `${label}: no extractable text was found.`;
}

function readPartMetadata(
  part: any,
): { attachmentId?: string; filename?: string; originalMimeType?: string } | null {
  const metadata = {
    ...(part?.source?.metadata && typeof part.source.metadata === "object"
      ? part.source.metadata
      : {}),
    ...(part?.metadata && typeof part.metadata === "object" ? part.metadata : {}),
  };
  const attachmentId =
    typeof metadata.attachmentId === "string"
      ? metadata.attachmentId
      : typeof part?.source?.attachmentId === "string"
        ? part.source.attachmentId
        : undefined;
  const filename =
    typeof metadata.filename === "string"
      ? metadata.filename
      : typeof part?.source?.filename === "string"
        ? part.source.filename
        : undefined;
  const originalMimeType =
    typeof metadata.originalMimeType === "string"
      ? metadata.originalMimeType
      : typeof part?.source?.mimeType === "string"
        ? part.source.mimeType
        : undefined;
  return { attachmentId, filename, originalMimeType };
}

function sanitizeFilename(filename: string): string {
  return safeHermesAttachmentFilename(filename);
}
