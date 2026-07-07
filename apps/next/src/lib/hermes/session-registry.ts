import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

type SessionRegistry = {
  version: 1;
  sessions: Record<string, { userId: string; updatedAt: string }>;
};

const EMPTY_REGISTRY: SessionRegistry = {
  version: 1,
  sessions: {},
};

export function hermesSessionRegistryPath(dataDir: string): string {
  return path.join(dataDir, "session-registry.json");
}

export async function registerSession({
  dataDir,
  sessionId,
  userId,
  updatedAt = new Date().toISOString(),
}: {
  dataDir: string;
  sessionId: string;
  userId: string;
  updatedAt?: string;
}): Promise<void> {
  const registry = await readSessionRegistry(dataDir);
  registry.sessions[sessionId] = { userId, updatedAt };
  await writeSessionRegistry(dataDir, registry);
}

export async function syncSessionsForUser({
  dataDir,
  userId,
  sessionIds,
  updatedAt = new Date().toISOString(),
}: {
  dataDir: string;
  userId: string;
  sessionIds: readonly string[];
  updatedAt?: string;
}): Promise<string[]> {
  const registry = await readSessionRegistry(dataDir);
  const nextIds = new Set(sessionIds);
  const removedSessionIds: string[] = [];

  for (const [sessionId, entry] of Object.entries(registry.sessions)) {
    if (entry.userId === userId && !nextIds.has(sessionId)) {
      delete registry.sessions[sessionId];
      removedSessionIds.push(sessionId);
    }
  }

  for (const sessionId of nextIds) {
    registry.sessions[sessionId] = { userId, updatedAt };
  }

  await writeSessionRegistry(dataDir, registry);
  return removedSessionIds;
}

export async function resolveSessionOwner({
  dataDir,
  sessionId,
}: {
  dataDir: string;
  sessionId: string;
}): Promise<string | null> {
  const registry = await readSessionRegistry(dataDir);
  return registry.sessions[sessionId]?.userId ?? null;
}

export async function removeSession({
  dataDir,
  sessionId,
}: {
  dataDir: string;
  sessionId: string;
}): Promise<void> {
  const registry = await readSessionRegistry(dataDir);
  if (!registry.sessions[sessionId]) {
    return;
  }
  delete registry.sessions[sessionId];
  await writeSessionRegistry(dataDir, registry);
}

async function readSessionRegistry(dataDir: string): Promise<SessionRegistry> {
  try {
    const raw = await readFile(hermesSessionRegistryPath(dataDir), "utf8");
    return normalizeSessionRegistry(JSON.parse(raw));
  } catch {
    return structuredClone(EMPTY_REGISTRY);
  }
}

async function writeSessionRegistry(dataDir: string, registry: SessionRegistry): Promise<void> {
  const filePath = hermesSessionRegistryPath(dataDir);
  const dir = path.dirname(filePath);
  const tempPath = path.join(dir, `.session-registry-${process.pid}-${randomUUID()}.tmp`);

  await mkdir(dir, { recursive: true });
  await writeFile(tempPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

function normalizeSessionRegistry(value: unknown): SessionRegistry {
  if (!value || typeof value !== "object" || (value as { version?: unknown }).version !== 1) {
    return structuredClone(EMPTY_REGISTRY);
  }

  const sessions = (value as { sessions?: unknown }).sessions;
  const normalizedSessions: SessionRegistry["sessions"] = {};
  if (sessions && typeof sessions === "object") {
    for (const [sessionId, entry] of Object.entries(sessions as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const userId = readString((entry as { userId?: unknown }).userId);
      if (!userId || !readString(sessionId)) {
        continue;
      }
      normalizedSessions[sessionId] = {
        userId,
        updatedAt:
          readString((entry as { updatedAt?: unknown }).updatedAt) ?? new Date().toISOString(),
      };
    }
  }

  return {
    version: 1,
    sessions: normalizedSessions,
  };
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
