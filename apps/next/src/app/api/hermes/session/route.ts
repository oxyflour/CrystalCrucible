import { getHermesManager, getHermesRuntimeConfig, toPublicSession } from "@/lib/hermes/manager";
import {
  HermesSessionContextError,
  requireHermesSessionContext,
} from "@/lib/hermes/session-context";
import { resolveHermesUserId, resolveHermesSessionId } from "@/lib/hermes/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const manager = getHermesManager();
  return Response.json({
    sessions: manager
      .list()
      .map((session) => toPublicSession(session, manager.getIdleSeconds())),
  });
}

export async function POST(request: Request) {
  const body = await readJsonBody(request);
  const userId = resolveHermesUserId({ request, body });
  const sessionId = resolveHermesSessionId({ request, body });
  const manager = getHermesManager();
  try {
    const ownerId = sessionId
      ? (
        await requireHermesSessionContext({
          dataDir: getHermesRuntimeConfig().dataDir,
          request,
          body,
        })
      ).userId
      : userId;
    const session = await manager.getOrCreate(ownerId);

    return Response.json({
      session: toPublicSession(session, manager.getIdleSeconds()),
      sessions: manager
        .list()
        .map((item) => toPublicSession(item, manager.getIdleSeconds())),
    });
  } catch (error) {
    if (error instanceof HermesSessionContextError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json(
      {
        error: error instanceof Error ? error.message : String(error),
        logPaths: manager.getLogPaths(userId),
      },
      { status: 500 },
    );
  }
}

async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
