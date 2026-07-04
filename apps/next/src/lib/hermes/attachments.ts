import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  HERMES_ATTACHMENT_ACCEPT,
  HERMES_ATTACHMENT_MAX_SIZE,
} from "./attachment-config";
import { slugifyUserId } from "./session-id";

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
  userId,
}: {
  dataDir: string;
  file: File;
  userId: string;
}): Promise<HermesAttachmentUploadResult> {
  if (file.size > HERMES_ATTACHMENT_MAX_SIZE) {
    throw new HermesAttachmentError(413, "file_too_large", "File exceeds the 10MB upload limit");
  }

  const filename = sanitizeFilename(file.name);
  const mimeType = resolveMimeType(file);
  if (!isSupportedMimeType(mimeType)) {
    throw new HermesAttachmentError(415, "unsupported_file_type", "Unsupported file type");
  }

  const attachmentId = randomUUID();
  const attachmentDir = path.join(dataDir, slugifyUserId(userId), "attachments", attachmentId);
  await mkdir(attachmentDir, { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(attachmentDir, filename), buffer);

  const metadata: AttachmentMetadata = {
    attachmentId,
    filename,
    originalMimeType: mimeType,
  };

  const extractedText = extractText(buffer, mimeType);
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
  userId,
}: {
  body: any;
  dataDir: string;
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
  userId,
}: {
  parts: any[];
  dataDir: string;
  userId: string;
}) {
  const normalized = [];
  for (const part of parts) {
    const hydratedPart = await hydratePersistedAttachmentReference({ part, dataDir, userId });
    if (hydratedPart?.type !== "document") {
      normalized.push(hydratedPart);
      continue;
    }

    const metadata = readPartMetadata(hydratedPart);
    const text = metadata?.attachmentId
      ? await readExtractedText(dataDir, userId, metadata.attachmentId)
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
  userId,
}: {
  part: any;
  dataDir: string;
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
    const buffer = await readFile(
      path.join(
        dataDir,
        slugifyUserId(userId),
        "attachments",
        metadata.attachmentId,
        sanitizeFilename(metadata.filename),
      ),
    );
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

async function readExtractedText(
  dataDir: string,
  userId: string,
  attachmentId: string,
): Promise<string | null> {
  if (!/^[a-zA-Z0-9_-]+$/.test(attachmentId)) {
    return null;
  }
  try {
    return await readFile(
      path.join(dataDir, slugifyUserId(userId), "attachments", attachmentId, "extracted.txt"),
      "utf8",
    );
  } catch {
    return null;
  }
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

function extractText(buffer: Buffer, mimeType: string): string | null {
  if (mimeType === "application/pdf") {
    return extractPdfText(buffer);
  }
  if (isTextMimeType(mimeType)) {
    return buffer.toString("utf8").replace(/^\uFEFF/, "");
  }
  return null;
}

function extractPdfText(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const strings = [...raw.matchAll(/\(([^()]*)\)\s*Tj/g)].map((match) =>
    unescapePdfString(match[1]),
  );
  return strings.join("\n").trim();
}

function unescapePdfString(value: string): string {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function resolveMimeType(file: File): string {
  const extensionMimeType = mimeTypeFromExtension(file.name);
  const declaredType = file.type.trim().toLowerCase().split(";")[0];
  if (!declaredType || declaredType === "application/octet-stream") {
    return extensionMimeType ?? "application/octet-stream";
  }
  return declaredType;
}

function mimeTypeFromExtension(filename: string): string | null {
  switch (path.extname(filename).toLowerCase()) {
    case ".txt":
      return "text/plain";
    case ".md":
      return "text/markdown";
    case ".csv":
      return "text/csv";
    case ".pdf":
      return "application/pdf";
    default:
      return null;
  }
}

function isSupportedMimeType(mimeType: string): boolean {
  return mimeType.startsWith("image/") || isTextMimeType(mimeType) || mimeType === "application/pdf";
}

function isTextMimeType(mimeType: string): boolean {
  return mimeType === "text/plain" || mimeType === "text/markdown" || mimeType === "text/csv";
}

function sanitizeFilename(filename: string): string {
  const base = path.basename(filename.replaceAll("\\", "/"));
  const safe = base.replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim().slice(0, 120);
  return safe || "attachment";
}
