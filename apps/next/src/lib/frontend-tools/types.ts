export const FRONTEND_MCP_SERVER_NAME = "copilotkit_frontend";
export const FRONTEND_MCP_TOOL_PREFIX = `mcp_${FRONTEND_MCP_SERVER_NAME}_`;
export const FRONTEND_MCP_SSE_PATH = "/api/hermes/frontend-tools/mcp/sse";

export type JsonSchema = {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: unknown;
  [key: string]: unknown;
};

export type FrontendToolDefinition = {
  name: string;
  title?: string;
  description: string;
  inputSchema: JsonSchema;
};

export type PendingFrontendToolCall = {
  callId: string;
  toolName: string;
  mcpToolName: string;
  arguments: unknown;
  createdAt: string;
};

export type FrontendToolResult =
  | { ok: true; result?: unknown }
  | { ok: false; error: string };

export function toMcpFrontendToolName(toolName: string): string {
  return `${FRONTEND_MCP_TOOL_PREFIX}${toolName}`;
}

export function fromMcpFrontendToolName(toolName: string): string {
  return toolName.startsWith(FRONTEND_MCP_TOOL_PREFIX)
    ? toolName.slice(FRONTEND_MCP_TOOL_PREFIX.length)
    : toolName;
}

export function assertFrontendToolDefinition(tool: FrontendToolDefinition): void {
  if (!/^[A-Za-z0-9_]+$/.test(tool.name)) {
    throw new Error("Frontend tool names may only contain letters, numbers, and underscores");
  }
  if (!tool.description.trim()) {
    throw new Error(`Frontend tool '${tool.name}' needs a description`);
  }
  if (!tool.inputSchema || typeof tool.inputSchema !== "object") {
    throw new Error(`Frontend tool '${tool.name}' needs an inputSchema object`);
  }
}
