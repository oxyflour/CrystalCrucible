import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { BuiltInAgent } from "@copilotkit/runtime/v2";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, normalizeCopilotAttachmentRequest, POST } from "./[[...copilotkit]]/route";
import { HERMES_SESSION_HEADER } from "@/lib/hermes/user";
import { registerSession } from "@/lib/hermes/session-registry";

vi.mock("@/lib/hermes/agent", () => ({
  createHermesAgent: vi.fn(async () => {
    const model = createOpenAICompatible({
      name: "hermes",
      baseURL: "http://127.0.0.1:1/v1",
      apiKey: "test-key",
    }).chatModel("test-user");

    return new BuiltInAgent({ model });
  }),
}));

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "copilotkit-attachments-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  delete process.env.HERMES_MANAGER_DATA_DIR;
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("CopilotKit route", () => {
  it("serves the single endpoint used by the CopilotKit React client", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice" });
    process.env.HERMES_MANAGER_DATA_DIR = dataDir;

    const response = await POST(
      new Request("http://localhost/api/copilotkit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [HERMES_SESSION_HEADER]: "session-1",
        },
        body: JSON.stringify({ method: "info" }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      agents: {
        hermes: {
          name: "hermes",
        },
      },
    });
  });

  it("keeps the multi-route info endpoint available", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice" });
    process.env.HERMES_MANAGER_DATA_DIR = dataDir;

    const response = await GET(
      new Request("http://localhost/api/copilotkit/info", {
        headers: {
          [HERMES_SESSION_HEADER]: "session-1",
        },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      agents: {
        hermes: {
          name: "hermes",
        },
      },
    });
  });

  it("routes single-endpoint agent runs instead of returning 404", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice" });
    process.env.HERMES_MANAGER_DATA_DIR = dataDir;

    const response = await POST(
      new Request("http://localhost/api/copilotkit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [HERMES_SESSION_HEADER]: "session-1",
        },
        body: JSON.stringify({
          method: "agent/run",
          params: { agentId: "hermes" },
        }),
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_request",
      message: "Missing request body for JSON handler",
    });
  });

  it("normalizes document attachments in single-endpoint agent runs", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice" });
    process.env.HERMES_MANAGER_DATA_DIR = dataDir;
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

    const request = new Request("http://localhost/api/copilotkit", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [HERMES_SESSION_HEADER]: "session-1",
      },
      body: JSON.stringify({
        method: "agent/run",
        params: { agentId: "hermes" },
        body: {
          sessionId: "session-1",
          messages: [
            {
              id: "message-1",
              role: "user",
              content: [
                { type: "text", text: "Read this." },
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
      }),
    });

    const normalized = await normalizeCopilotAttachmentRequest(request, { dataDir });
    const envelope = await normalized.json();

    expect(envelope.body.messages[0].content).toEqual([
      { type: "text", text: "Read this." },
      { type: "text", text: 'Attached file "notes.txt":\n\nExtracted document text.' },
      imagePart,
    ]);
  });
});
