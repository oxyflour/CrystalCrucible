import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { normalizeCopilotRunAttachments } from "@/lib/hermes/attachments";
import { createHermesAgent } from "@/lib/hermes/agent";
import { getHermesRuntimeConfig } from "@/lib/hermes/manager";
import { resolveHermesUserId } from "@/lib/hermes/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const copilotRuntime = new CopilotRuntime({
  agents: async ({ request }) => {
    const userId = resolveHermesUserId({ request });
    return {
      hermes: await createHermesAgent(userId),
    };
  },
});

const multiRouteHandler = createCopilotRuntimeHandler({
  runtime: copilotRuntime,
  basePath: "/api/copilotkit",
});

const singleRouteHandler = createCopilotRuntimeHandler({
  runtime: copilotRuntime,
  basePath: "/api/copilotkit",
  mode: "single-route",
});

async function handler(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname.replace(/\/$/, "");
  const normalizedRequest = await normalizeCopilotAttachmentRequest(request);
  if (pathname === "/api/copilotkit" && request.method.toUpperCase() === "POST") {
    return singleRouteHandler(normalizedRequest);
  }
  return multiRouteHandler(normalizedRequest);
}

export async function normalizeCopilotAttachmentRequest(
  request: Request,
  options: { dataDir?: string } = {},
): Promise<Request> {
  if (request.method.toUpperCase() !== "POST") {
    return request;
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return request;
  }

  const pathname = new URL(request.url).pathname.replace(/\/$/, "");
  const dataDir = options.dataDir ?? getHermesRuntimeConfig().dataDir;

  if (pathname === "/api/copilotkit") {
    const envelope = await readJsonObject(request);
    if (!envelope || envelope.method !== "agent/run") {
      return request;
    }
    const body = await normalizeCopilotRunAttachments({
      body: envelope.body,
      dataDir,
      userId: resolveHermesUserId({ request, body: envelope.body }),
    });
    return withJsonBody(request, { ...envelope, body });
  }

  if (isMultiRouteAgentRun(pathname)) {
    const body = await readJsonObject(request);
    if (!body) {
      return request;
    }
    return withJsonBody(
      request,
      await normalizeCopilotRunAttachments({
        body,
        dataDir,
        userId: resolveHermesUserId({ request, body }),
      }),
    );
  }

  return request;
}

async function readJsonObject(request: Request): Promise<Record<string, any> | null> {
  try {
    const body = await request.clone().json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

function withJsonBody(request: Request, body: unknown): Request {
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify(body),
    signal: request.signal,
  });
}

function isMultiRouteAgentRun(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  const length = segments.length;
  return length >= 3 && segments[length - 3] === "agent" && segments[length - 1] === "run";
}

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
