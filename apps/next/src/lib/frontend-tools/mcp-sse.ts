import { randomUUID } from "node:crypto";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { JSONRPCMessageSchema, type JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { frontendToolBroker } from "./broker";
import { createFrontendToolsMcpServer } from "./mcp-server";
import { FRONTEND_MCP_SSE_PATH } from "./types";

const encoder = new TextEncoder();

type SseSession = {
  userId: string;
  server: Server;
  transport: WebSseTransport;
  unsubscribe: () => void;
};

type SseGlobal = typeof globalThis & {
  __crystalFrontendMcpSseSessions?: Map<string, SseSession>;
};

const sessions =
  (globalThis as SseGlobal).__crystalFrontendMcpSseSessions ?? new Map<string, SseSession>();
(globalThis as SseGlobal).__crystalFrontendMcpSseSessions = sessions;

export function createFrontendToolsMcpSseResponse(userId: string): Response {
  const sessionId = randomUUID();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const server = createFrontendToolsMcpServer(userId);
      const transport = new WebSseTransport(sessionId, sseEndpointForUser(userId), controller);
      let initialized = false;
      server.oninitialized = () => {
        initialized = true;
      };
      const unsubscribe = frontendToolBroker.subscribeToolListChanged(userId, () => {
        if (initialized) {
          void server.sendToolListChanged().catch((error) => transport.onerror?.(error));
        }
      });
      sessions.set(sessionId, { userId, server, transport, unsubscribe });
      transport.onclose = () => closeFrontendToolsMcpSseSession(sessionId);
      await server.connect(transport);
    },
    cancel() {
      closeFrontendToolsMcpSseSession(sessionId);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}

export async function postFrontendToolsMcpSseMessage(
  userId: string,
  sessionId: string | null,
  body: unknown,
  request: Request,
): Promise<Response> {
  if (!sessionId) {
    return new Response("Missing sessionId", { status: 400 });
  }
  const session = sessions.get(sessionId);
  if (!session || session.userId !== userId) {
    return new Response("SSE session not found", { status: 404 });
  }

  try {
    await session.transport.handleMessage(body, request);
  } catch (error) {
    return new Response(`Invalid message: ${errorMessage(error)}`, { status: 400 });
  }
  return new Response("Accepted", { status: 202 });
}

export function closeFrontendToolsMcpSseSession(sessionId: string): void {
  const session = sessions.get(sessionId);
  if (!session) {
    return;
  }
  sessions.delete(sessionId);
  session.unsubscribe();
  void session.server.close().catch((error) => session.transport.onerror?.(error));
}

class WebSseTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  private closed = false;

  constructor(
    readonly sessionId: string,
    private readonly endpoint: string,
    private readonly controller: ReadableStreamDefaultController<Uint8Array>,
  ) {}

  async start(): Promise<void> {
    this.write("endpoint", appendSessionId(this.endpoint, this.sessionId));
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.write("message", JSON.stringify(message));
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      this.controller.close();
    } catch {
      // The stream may already be closed by the client disconnecting.
    }
    this.onclose?.();
  }

  async handleMessage(message: unknown, _request: Request): Promise<void> {
    this.onmessage?.(JSONRPCMessageSchema.parse(message));
  }

  private write(event: string, data: string): void {
    if (this.closed) {
      return;
    }
    this.controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
  }
}

function sseEndpointForUser(userId: string): string {
  const params = new URLSearchParams({ userId });
  return `${FRONTEND_MCP_SSE_PATH}?${params.toString()}`;
}

function appendSessionId(endpoint: string, sessionId: string): string {
  const url = new URL(endpoint, "http://localhost");
  url.searchParams.set("sessionId", sessionId);
  return `${url.pathname}${url.search}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
