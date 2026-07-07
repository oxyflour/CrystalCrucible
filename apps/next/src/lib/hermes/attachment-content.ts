import path from "node:path";

export function extractHermesAttachmentText(buffer: Buffer, mimeType: string): string | null {
  if (mimeType === "application/pdf") {
    return extractPdfText(buffer);
  }
  if (isTextMimeType(mimeType)) {
    return buffer.toString("utf8").replace(/^\uFEFF/, "");
  }
  return null;
}

export function resolveHermesAttachmentMimeType(file: File): string {
  const extensionMimeType = mimeTypeFromExtension(file.name);
  const declaredType = file.type.trim().toLowerCase().split(";")[0];
  if (!declaredType || declaredType === "application/octet-stream") {
    return extensionMimeType ?? "application/octet-stream";
  }
  return declaredType;
}

export function isSupportedHermesAttachmentMimeType(mimeType: string): boolean {
  return mimeType.startsWith("image/") || isTextMimeType(mimeType) || mimeType === "application/pdf";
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

function isTextMimeType(mimeType: string): boolean {
  return mimeType === "text/plain" || mimeType === "text/markdown" || mimeType === "text/csv";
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
