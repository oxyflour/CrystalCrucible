import { describe, expect, it, vi } from "vitest";
import { createHermesAgent, HermesOpenAIAdapter } from "./agent";
import { getHermesManager } from "./manager";
import type { ManagedHermesSession } from "./process-manager";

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

describe("createHermesAgent", () => {
  it("uses the user's Hermes session as a CopilotKit chat model", async () => {
    const manager = {
      getOrCreate: vi.fn(async () => session),
    };
    vi.mocked(getHermesManager).mockReturnValue(manager as never);

    const agent = await createHermesAgent("Alice");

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
