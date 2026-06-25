import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { createHermesAgent } from "@/lib/hermes/agent";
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

function handler(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname.replace(/\/$/, "");
  if (pathname === "/api/copilotkit" && request.method.toUpperCase() === "POST") {
    return singleRouteHandler(request);
  }
  return multiRouteHandler(request);
}

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
