import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  registerSession,
  removeSession,
  resolveSessionOwner,
  syncSessionsForUser,
} from "./session-registry";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-session-registry-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("session registry", () => {
  it("registers a session and resolves its owner", async () => {
    const dataDir = await tempDir();

    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice Example" });

    await expect(resolveSessionOwner({ dataDir, sessionId: "session-1" })).resolves.toBe(
      "Alice Example",
    );
  });

  it("replaces a user's registry sessions without touching other users", async () => {
    const dataDir = await tempDir();

    await registerSession({ dataDir, sessionId: "keep", userId: "Alice Example" });
    await registerSession({ dataDir, sessionId: "remove", userId: "Alice Example" });
    await registerSession({ dataDir, sessionId: "other", userId: "Bob Example" });

    await expect(
      syncSessionsForUser({
        dataDir,
        userId: "Alice Example",
        sessionIds: ["keep", "new"],
      }),
    ).resolves.toEqual(["remove"]);

    await expect(resolveSessionOwner({ dataDir, sessionId: "keep" })).resolves.toBe("Alice Example");
    await expect(resolveSessionOwner({ dataDir, sessionId: "new" })).resolves.toBe("Alice Example");
    await expect(resolveSessionOwner({ dataDir, sessionId: "remove" })).resolves.toBeNull();
    await expect(resolveSessionOwner({ dataDir, sessionId: "other" })).resolves.toBe("Bob Example");
  });

  it("removes a session owner mapping", async () => {
    const dataDir = await tempDir();

    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice Example" });
    await removeSession({ dataDir, sessionId: "session-1" });

    await expect(resolveSessionOwner({ dataDir, sessionId: "session-1" })).resolves.toBeNull();
  });
});
