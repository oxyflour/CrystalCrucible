import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HERMES_SESSION_HEADER } from "@/lib/hermes/user";
import { registerSession } from "@/lib/hermes/session-registry";
import { handleAttachmentPost } from "./route";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-attachments-route-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("POST /api/hermes/attachments", () => {
  it("stores accepted uploads for the current user", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Route User" });
    const form = new FormData();
    form.set("file", new File(["hello"], "notes.txt", { type: "text/plain" }));

    const response = await handleAttachmentPost(
      new Request("http://localhost/api/hermes/attachments", {
        method: "POST",
        headers: {
          [HERMES_SESSION_HEADER]: "session-1",
        },
        body: form,
      }),
      { dataDir },
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      type: "data",
      mimeType: "text/plain",
      metadata: {
        filename: "notes.txt",
        originalMimeType: "text/plain",
        extractedText: true,
      },
    });

    const attachmentId = String(body.metadata.attachmentId);
    await expect(
      readFile(
        path.join(
          dataDir,
          "route-user",
          "sessions",
          "session-1",
          "attachments",
          attachmentId,
          "notes.txt",
        ),
        "utf8",
      ),
    ).resolves.toBe("hello");
  });

  it("rejects unsupported uploads", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Route User" });
    const form = new FormData();
    form.set("file", new File(["{}"], "data.json", { type: "application/json" }));

    const response = await handleAttachmentPost(
      new Request("http://localhost/api/hermes/attachments", {
        method: "POST",
        headers: {
          [HERMES_SESSION_HEADER]: "session-1",
        },
        body: form,
      }),
      { dataDir },
    );

    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toMatchObject({
      error: "unsupported_file_type",
    });
  });
});
