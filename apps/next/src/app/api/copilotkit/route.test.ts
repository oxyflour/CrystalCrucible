import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { BuiltInAgent } from "@copilotkit/runtime/v2";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./[[...copilotkit]]/route";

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

describe("CopilotKit route", () => {
  it("serves the single endpoint used by the CopilotKit React client", async () => {
    const response = await POST(
      new Request("http://localhost/api/copilotkit", {
        method: "POST",
        headers: { "content-type": "application/json" },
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
    const response = await GET(new Request("http://localhost/api/copilotkit/info"));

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
    const response = await POST(
      new Request("http://localhost/api/copilotkit", {
        method: "POST",
        headers: { "content-type": "application/json" },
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
});
