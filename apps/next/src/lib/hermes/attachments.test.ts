import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  HERMES_ATTACHMENT_MAX_SIZE,
  normalizeCopilotRunAttachments,
  processHermesAttachmentUpload,
} from "./attachments";
import { registerSession } from "./session-registry";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-attachments-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("processHermesAttachmentUpload", () => {
  it("stores uploads in the user's attachment directory", async () => {
    const dataDir = await tempDir();
    const file = new File(["hello from notes"], "notes.md", { type: "text/markdown" });

    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice Example" });
    const result = await processHermesAttachmentUpload({
      dataDir,
      file,
      sessionId: "session-1",
      userId: "Alice Example",
    });

    expect(result).toMatchObject({
      type: "data",
      mimeType: "text/markdown",
      metadata: {
        filename: "notes.md",
        originalMimeType: "text/markdown",
        extractedText: true,
      },
    });

    const attachmentId = String(result.metadata.attachmentId);
    await expect(
      readFile(
        path.join(dataDir, "alice-example", "sessions", "session-1", "attachments", attachmentId, "notes.md"),
        "utf8",
      ),
    ).resolves.toBe("hello from notes");
    await expect(
      readFile(
        path.join(
          dataDir,
          "alice-example",
          "sessions",
          "session-1",
          "attachments",
          attachmentId,
          "extracted.txt",
        ),
        "utf8",
      ),
    ).resolves.toBe("hello from notes");
  });

  it("rejects unsupported file types", async () => {
    const dataDir = await tempDir();
    const file = new File(["{}"], "data.json", { type: "application/json" });

    await expect(
      processHermesAttachmentUpload({
        dataDir,
        file,
        sessionId: "session-1",
        userId: "Alice",
      }),
    ).rejects.toMatchObject({ status: 415 });
  });

  it("rejects oversized files", async () => {
    const dataDir = await tempDir();
    const file = new File([new Uint8Array(HERMES_ATTACHMENT_MAX_SIZE + 1)], "large.txt", {
      type: "text/plain",
    });

    await expect(
      processHermesAttachmentUpload({
        dataDir,
        file,
        sessionId: "session-1",
        userId: "Alice",
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("extracts simple text-bearing PDFs into a sidecar file", async () => {
    const dataDir = await tempDir();
    const pdf = "%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT\n(Hello PDF) Tj\nET\nendstream\nendobj\n%%EOF";
    const file = new File([pdf], "sample.pdf", { type: "application/pdf" });

    const result = await processHermesAttachmentUpload({
      dataDir,
      file,
      sessionId: "session-1",
      userId: "Alice",
    });

    expect(result.metadata.extractedText).toBe(true);
    await expect(
      readFile(
        path.join(
          dataDir,
          "alice",
          "sessions",
          "session-1",
          "attachments",
          String(result.metadata.attachmentId),
          "extracted.txt",
        ),
        "utf8",
      ),
    ).resolves.toBe("Hello PDF");
  });
});

describe("normalizeCopilotRunAttachments", () => {
  it("converts document attachments into text while preserving image parts", async () => {
    const dataDir = await tempDir();
    const extractedPath = path.join(
      dataDir,
      "alice",
      "sessions",
      "session-1",
      "attachments",
      "att-1",
      "extracted.txt",
    );
    await mkdir(path.dirname(extractedPath), { recursive: true });
    await writeFile(extractedPath, "Extracted document text.", "utf8");
    const imagePart = {
      type: "image",
      source: { type: "data", value: "base64-image", mimeType: "image/png" },
    };

    const body = await normalizeCopilotRunAttachments({
      body: {
        messages: [
          {
            id: "message-1",
            role: "user",
            content: [
              { type: "text", text: "Please read this." },
              {
                type: "document",
                source: { type: "data", value: "ignored", mimeType: "text/plain" },
                metadata: { attachmentId: "att-1", filename: "notes.txt" },
              },
              imagePart,
            ],
          },
        ],
      },
      dataDir,
      sessionId: "session-1",
      userId: "Alice",
    });

    expect(body.messages[0].content).toEqual([
      { type: "text", text: "Please read this." },
      { type: "text", text: 'Attached file "notes.txt":\n\nExtracted document text.' },
      imagePart,
    ]);
  });

  it("hydrates persisted image attachment references before sending a run", async () => {
    const dataDir = await tempDir();
    const attachmentDir = path.join(
      dataDir,
      "alice",
      "sessions",
      "session-1",
      "attachments",
      "att-1",
    );
    await mkdir(attachmentDir, { recursive: true });
    await writeFile(path.join(attachmentDir, "image.png"), "image-bytes");

    const body = await normalizeCopilotRunAttachments({
      body: {
        messages: [
          {
            id: "message-1",
            role: "user",
            content: [
              { type: "text", text: "Describe this." },
              {
                type: "image",
                source: {
                  type: "attachment",
                  attachmentId: "att-1",
                  filename: "image.png",
                  mimeType: "image/png",
                },
              },
            ],
          },
        ],
      },
      dataDir,
      sessionId: "session-1",
      userId: "Alice",
    });

    expect(body.messages[0].content[1]).toEqual({
      type: "image",
      source: {
        type: "data",
        value: Buffer.from("image-bytes").toString("base64"),
        mimeType: "image/png",
      },
      metadata: {
        attachmentId: "att-1",
        filename: "image.png",
        originalMimeType: "image/png",
      },
    });
  });
});
