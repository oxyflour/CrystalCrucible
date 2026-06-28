import { afterEach, describe, expect, it } from "vitest";
import { frontendToolBroker, resetFrontendToolBrokerForTests } from "./broker";
import {
  createFrontendToolsMcpSseResponse,
  postFrontendToolsMcpSseMessage,
} from "./mcp-sse";

const decoder = new TextDecoder();

afterEach(() => {
  resetFrontendToolBrokerForTests();
});

describe("frontend tools MCP SSE transport", () => {
  it("accepts MCP posts and pushes tool list change notifications", async () => {
    const response = createFrontendToolsMcpSseResponse("alice");
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();

    try {
      const endpointEvent = await readEvent(reader!);
      const sessionId = new URL(
        endpointEvent.match(/^data: (.+)$/m)?.[1] ?? "",
        "http://localhost",
      ).searchParams.get("sessionId");
      expect(sessionId).toBeTruthy();

      await expect(post(sessionId, initializeRequest())).resolves.toMatchObject({ status: 202 });
      await expect(readEvent(reader!)).resolves.toContain('"id":1');

      await post(sessionId, { jsonrpc: "2.0", method: "notifications/initialized" });
      frontendToolBroker.registerTools("alice", [
        {
          name: "set_mode",
          description: "Set the UI mode",
          inputSchema: { type: "object", properties: {} },
        },
      ]);

      await expect(readEvent(reader!)).resolves.toContain("notifications/tools/list_changed");
    } finally {
      await reader?.cancel();
    }
  });
});

async function post(sessionId: string | null, body: unknown) {
  return postFrontendToolsMcpSseMessage(
    "alice",
    sessionId,
    body,
    new Request("http://localhost/api/hermes/frontend-tools/mcp/sse"),
  );
}

async function readEvent(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const chunk = await reader.read();
  expect(chunk.done).toBe(false);
  return decoder.decode(chunk.value);
}

function initializeRequest() {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-client", version: "0.1.0" },
    },
  };
}
