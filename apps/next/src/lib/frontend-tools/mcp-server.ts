import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { frontendToolBroker } from "./broker";
import {
  getManifestFrontendTools,
  getManifestFrontendToolsVersion,
  mergeFrontendTools,
} from "./manifest";
import type { FrontendToolDefinition } from "./types";

export function createFrontendToolsMcpServer(userId: string): Server {
  const server = new Server(
    { name: "copilotkit-frontend", version: "0.1.0" },
    {
      capabilities: {
        tools: { listChanged: true },
      },
      instructions: "Calls frontend tools registered by the active browser.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: listFrontendTools(userId).tools.map(toMcpTool),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      const result = await frontendToolBroker.callTool(
        userId,
        request.params.name,
        request.params.arguments ?? {},
      );
      return {
        content: [{ type: "text" as const, text: stringifyResult(result) }],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: errorMessage(error) }],
      };
    }
  });

  return server;
}

export function listFrontendTools(userId: string) {
  const live = frontendToolBroker.listTools(userId);
  const manifestVersion = getManifestFrontendToolsVersion();
  return {
    version: `${manifestVersion}:${live.version}`,
    tools: mergeFrontendTools(getManifestFrontendTools(), live.tools),
  };
}

function toMcpTool(tool: FrontendToolDefinition) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
  };
}

function stringifyResult(result: unknown): string {
  return typeof result === "string" ? result : JSON.stringify(result ?? null);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
