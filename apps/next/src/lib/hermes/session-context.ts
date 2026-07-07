import { resolveSessionOwner } from "./session-registry";
import { resolveHermesSessionId } from "./user";

type SessionSource = {
  dataDir: string;
  request: Request;
  body?: unknown;
};

export class HermesSessionContextError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "HermesSessionContextError";
  }
}

export async function requireHermesSessionContext({
  dataDir,
  request,
  body,
}: SessionSource): Promise<{ sessionId: string; userId: string }> {
  const sessionId = resolveHermesSessionId({ request, body });
  if (!sessionId) {
    throw new HermesSessionContextError("Missing Hermes sessionId", 400);
  }

  const userId = await resolveSessionOwner({ dataDir, sessionId });
  if (!userId) {
    throw new HermesSessionContextError(`Unknown Hermes sessionId: ${sessionId}`, 404);
  }

  return { sessionId, userId };
}
