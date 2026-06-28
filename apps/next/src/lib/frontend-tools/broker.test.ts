import { afterEach, describe, expect, it } from "vitest";
import {
  frontendToolBroker,
  resetFrontendToolBrokerForTests,
} from "./broker";

const schema = {
  type: "object",
  properties: {
    value: { type: "string" },
  },
  required: ["value"],
};

afterEach(() => {
  resetFrontendToolBrokerForTests();
});

describe("frontendToolBroker", () => {
  it("registers browser tools and exposes a versioned MCP list", () => {
    const first = frontendToolBroker.registerTools("alice", [
      { name: "set_mode", description: "Set the UI mode", inputSchema: schema },
    ]);
    const second = frontendToolBroker.listTools("alice");

    expect(first.version).toBe(1);
    expect(second).toMatchObject({
      version: 1,
      tools: [{ name: "set_mode", description: "Set the UI mode" }],
    });
  });

  it("notifies subscribers when a user's tool list changes", () => {
    const versions: number[] = [];
    const unsubscribe = frontendToolBroker.subscribeToolListChanged("alice", (snapshot) => {
      versions.push(snapshot.version);
    });

    frontendToolBroker.registerTools("alice", [
      { name: "set_mode", description: "Set the UI mode", inputSchema: schema },
    ]);
    frontendToolBroker.heartbeat("alice", ["set_mode"]);
    unsubscribe();
    frontendToolBroker.replaceTools("alice", []);

    expect(versions).toEqual([1]);
  });

  it("queues MCP calls for the browser and resolves with the browser result", async () => {
    frontendToolBroker.registerTools("alice", [
      { name: "set_mode", description: "Set the UI mode", inputSchema: schema },
    ]);

    const call = frontendToolBroker.callTool("alice", "set_mode", { value: "dark" }, 500);
    const pending = await frontendToolBroker.takePendingCalls("alice", 1);

    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      toolName: "set_mode",
      arguments: { value: "dark" },
    });

    frontendToolBroker.submitResult("alice", pending[0].callId, {
      ok: true,
      result: { applied: true },
    });

    await expect(call).resolves.toEqual({ applied: true });
  });

  it("rejects calls when no active browser has registered the tool", async () => {
    await expect(
      frontendToolBroker.callTool("alice", "set_mode", { value: "dark" }, 10),
    ).rejects.toThrow("Frontend tool is not registered");
  });
});
