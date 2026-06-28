import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createFrontendToolsMcpServer } from "./mcp-server";
import { frontendToolBroker, resetFrontendToolBrokerForTests } from "./broker";

afterEach(() => {
  resetFrontendToolBrokerForTests();
});

describe("createFrontendToolsMcpServer", () => {
  it("lists manifest and live browser tools", async () => {
    frontendToolBroker.registerTools("alice", [
      {
        name: "set_mode",
        description: "Set the UI mode",
        inputSchema: { type: "object", properties: {} },
      },
    ]);

    const { client, close } = await connectClient("alice");
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(["show_frontend_notice", "set_mode"]),
      );
    } finally {
      await close();
    }
  });

  it("calls browser tools through the broker", async () => {
    frontendToolBroker.registerTools("alice", [
      {
        name: "set_mode",
        description: "Set the UI mode",
        inputSchema: { type: "object", properties: {} },
      },
    ]);

    const { client, close } = await connectClient("alice");
    try {
      const call = client.callTool({ name: "set_mode", arguments: { value: "dark" } });
      const pending = await frontendToolBroker.takePendingCalls("alice", 1);
      frontendToolBroker.submitResult("alice", pending[0].callId, {
        ok: true,
        result: { applied: true },
      });

      await expect(call).resolves.toMatchObject({
        content: [{ type: "text", text: "{\"applied\":true}" }],
      });
    } finally {
      await close();
    }
  });
});

async function connectClient(userId: string) {
  const server = createFrontendToolsMcpServer(userId);
  const client = new Client({ name: "test-client", version: "0.1.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
