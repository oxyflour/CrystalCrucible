import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { streamText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHermesAgent, filterHermesOpenAISseFetch, HermesOpenAIAdapter } from "./agent";
import { getHermesManager } from "./manager";
import type { ManagedHermesSession } from "./process-manager";
import { registerSession } from "./session-registry";

vi.mock("./manager", () => ({
  getHermesManager: vi.fn(),
}));

const session = {
  userId: "Alice",
  slug: "alice",
  homeDir: "/tmp/hermes/alice",
  host: "127.0.0.1",
  port: 18765,
  apiKey: "session-key",
  modelName: "alice",
  baseUrl: "http://127.0.0.1:18765/v1",
  child: { killed: false, exitCode: null },
  logPaths: {
    stdout: "/tmp/hermes/alice/logs/supervisor.stdout.log",
    stderr: "/tmp/hermes/alice/logs/supervisor.stderr.log",
  },
  lastSeen: 0,
} satisfies ManagedHermesSession;

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-agent-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("createHermesAgent", () => {
  it("uses the user's Hermes session as a CopilotKit chat model", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice" });
    const manager = {
      getOrCreate: vi.fn(async () => session),
    };
    vi.mocked(getHermesManager).mockReturnValue(manager as never);

    const agent = await createHermesAgent("session-1", { dataDir });

    expect(manager.getOrCreate).toHaveBeenCalledWith("Alice");
    const config = (agent as unknown as { config: Record<string, unknown> }).config;
    expect(config).not.toHaveProperty("factory");
    expect(config).toMatchObject({
      forwardSystemMessages: true,
      forwardDeveloperMessages: true,
    });

    const model = config.model as { provider: string; modelId: string };
    expect(model.provider).toBe("hermes.chat");
    expect(model.modelId).toBe("alice");
  });
});

describe("HermesOpenAIAdapter", () => {
  it("forces the AI SDK model onto the OpenAI-compatible chat endpoint", () => {
    const model = new HermesOpenAIAdapter(session).getLanguageModel() as {
      provider: string;
      modelId: string;
    };

    expect(model.provider).toBe("hermes.chat");
    expect(model.modelId).toBe("alice");
  });
});

describe("filterHermesOpenAISseFetch", () => {
  it("removes Hermes progress events from OpenAI-compatible chat streams", async () => {
    const sse = [
      'data: {"choices":[{"delta":{"role":"assistant"}}]}',
      "",
      "event: hermes.tool.progress",
      'data: {"tool":"search_files","label":"mcp","status":"running"}',
      "",
      'data: {"choices":[{"delta":{"content":"ok"}}]}',
      "",
      "data: [DONE]",
      "",
    ].join("\n");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(sse, { headers: { "content-type": "text/event-stream" } })),
    );

    const response = await filterHermesOpenAISseFetch(
      "http://127.0.0.1:18765/v1/chat/completions",
      { method: "POST" },
    );

    const body = await response.text();
    expect(body).toContain('data: {"choices":[{"delta":{"role":"assistant"}}]}');
    expect(body).toContain('data: {"choices":[{"delta":{"content":"ok"}}]}');
    expect(body).toContain("data: [DONE]");
    expect(body).not.toContain("hermes.tool.progress");
    expect(body).not.toContain("search_files");
  });

  it("leaves non-chat SSE responses unchanged", async () => {
    const sse = [
      "event: hermes.tool.progress",
      'data: {"tool":"search_files","status":"running"}',
      "",
    ].join("\n");
    const original = new Response(sse, { headers: { "content-type": "text/event-stream" } });
    vi.stubGlobal("fetch", vi.fn(async () => original));

    const response = await filterHermesOpenAISseFetch("http://127.0.0.1:18765/v1/models");

    expect(response).toBe(original);
    expect(await response.text()).toBe(sse);
  });

  it("lets the AI SDK parse Hermes chat streams that include progress events", async () => {
    const sse = [
      openAIChunk('{"content":"ok"}', null),
      "",
      "event: hermes.tool.progress",
      'data: {"tool":"search_files","label":"mcp","status":"running"}',
      "",
      openAIChunk("{}", "stop"),
      "",
      "data: [DONE]",
      "",
    ].join("\n");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(sse, { headers: { "content-type": "text/event-stream" } })),
    );

    const model = new HermesOpenAIAdapter(session).getLanguageModel();
    const result = streamText({ model, prompt: "hello" });

    await expect(result.text).resolves.toBe("ok");
  });
});

function openAIChunk(delta: string, finishReason: string | null): string {
  return [
    "data: {",
    '"id":"chatcmpl-test",',
    '"object":"chat.completion.chunk",',
    '"created":0,',
    '"model":"alice",',
    `"choices":[{"index":0,"delta":${delta},"finish_reason":${JSON.stringify(finishReason)}}]`,
    "}",
  ].join("");
}
