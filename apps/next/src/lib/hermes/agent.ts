import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { OpenAIAdapter } from "@copilotkit/runtime";
import { BuiltInAgent } from "@copilotkit/runtime/v2";
import { getHermesManager, getHermesRuntimeConfig } from "./manager";
import type { ManagedHermesSession } from "./process-manager";
import { resolveSessionOwner } from "./session-registry";

export async function createHermesAgent(
  sessionId: string,
  options: { dataDir?: string } = {},
): Promise<BuiltInAgent> {
  if (!sessionId) {
    throw new Error("Missing Hermes sessionId");
  }
  const dataDir = options.dataDir ?? getHermesRuntimeConfig().dataDir;
  const userId = await resolveSessionOwner({ dataDir, sessionId });
  if (!userId) {
    throw new Error(`Unknown Hermes sessionId: ${sessionId}`);
  }
  const manager = getHermesManager();
  const session = await manager.getOrCreate(userId);
  const model = new HermesOpenAIAdapter(session).getLanguageModel();

  return new BuiltInAgent({
    model,
    forwardSystemMessages: true,
    forwardDeveloperMessages: true,
  });
}

export class HermesOpenAIAdapter extends OpenAIAdapter {
  constructor(private readonly session: ManagedHermesSession) {
    super({ model: session.modelName });
  }

  override getLanguageModel(): ReturnType<OpenAIAdapter["getLanguageModel"]> {
    return createOpenAICompatible({
      name: "hermes",
      baseURL: this.session.baseUrl,
      apiKey: this.session.apiKey,
      includeUsage: true,
      fetch: filterHermesOpenAISseFetch,
    }).chatModel(this.session.modelName) as ReturnType<OpenAIAdapter["getLanguageModel"]>;
  }
}

export async function filterHermesOpenAISseFetch(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): ReturnType<typeof fetch> {
  const response = await fetch(input, init);
  const body = response.body;
  if (!body || !shouldFilterHermesSse(input, response)) {
    return response;
  }

  return new Response(filterHermesSseStream(body), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function shouldFilterHermesSse(input: Parameters<typeof fetch>[0], response: Response): boolean {
  if (!response.body) {
    return false;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("text/event-stream")) {
    return false;
  }
  const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  try {
    return new URL(url).pathname.endsWith("/chat/completions");
  } catch {
    return url.includes("/chat/completions");
  }
}

function filterHermesSseStream(stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const boundary = findSseBoundary(buffer);
        if (boundary) {
          const block = buffer.slice(0, boundary.contentEnd);
          const raw = buffer.slice(0, boundary.blockEnd);
          buffer = buffer.slice(boundary.blockEnd);
          if (shouldForwardSseBlock(block)) {
            controller.enqueue(encoder.encode(raw));
            return;
          }
          continue;
        }

        const next = await reader.read();
        if (next.done) {
          buffer += decoder.decode();
          if (buffer && shouldForwardSseBlock(buffer)) {
            controller.enqueue(encoder.encode(buffer));
          }
          controller.close();
          return;
        }
        buffer += decoder.decode(next.value, { stream: true });
      }
    },
    cancel(reason) {
      void reader.cancel(reason);
    },
  });
}

function findSseBoundary(text: string): { contentEnd: number; blockEnd: number } | null {
  const lf = text.indexOf("\n\n");
  const crlf = text.indexOf("\r\n\r\n");
  if (lf === -1 && crlf === -1) {
    return null;
  }
  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { contentEnd: crlf, blockEnd: crlf + 4 };
  }
  return { contentEnd: lf, blockEnd: lf + 2 };
}

function shouldForwardSseBlock(block: string): boolean {
  let eventName = "message";
  let hasData = false;
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim() || "message";
    } else if (line.startsWith("data:")) {
      hasData = true;
    }
  }
  return !hasData || eventName === "message";
}
