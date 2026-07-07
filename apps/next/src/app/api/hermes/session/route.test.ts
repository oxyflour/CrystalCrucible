import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HERMES_SESSION_HEADER } from "@/lib/hermes/user";
import { registerSession } from "@/lib/hermes/session-registry";
import { getHermesManager } from "@/lib/hermes/manager";
import { POST } from "./route";

vi.mock("@/lib/hermes/manager", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hermes/manager")>();
  return {
    ...actual,
    getHermesManager: vi.fn(),
  };
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-session-route-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.clearAllMocks();
  delete process.env.HERMES_MANAGER_DATA_DIR;
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("POST /api/hermes/session", () => {
  it("starts the owner's Hermes process when given a sessionId", async () => {
    const dataDir = await tempDir();
    await registerSession({ dataDir, sessionId: "session-1", userId: "Alice Example" });
    process.env.HERMES_MANAGER_DATA_DIR = dataDir;

    const manager = {
      getIdleSeconds: vi.fn(() => 900),
      list: vi.fn(() => []),
      getOrCreate: vi.fn(async () => ({
        userId: "Alice Example",
        slug: "alice-example",
        homeDir: "/tmp/hermes/alice-example",
        host: "127.0.0.1",
        port: 18765,
        apiKey: "secret",
        modelName: "test-model",
        baseUrl: "http://127.0.0.1:18765/v1",
        child: { pid: 1234 },
        logPaths: { stdout: "/tmp/stdout.log", stderr: "/tmp/stderr.log" },
        lastSeen: 0,
      })),
      getLogPaths: vi.fn(() => ({ stdout: "/tmp/stdout.log", stderr: "/tmp/stderr.log" })),
    };
    vi.mocked(getHermesManager).mockReturnValue(manager as never);

    const response = await POST(
      new Request("http://localhost/api/hermes/session", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [HERMES_SESSION_HEADER]: "session-1",
        },
        body: JSON.stringify({ sessionId: "session-1" }),
      }),
    );

    expect(response.status).toBe(200);
    expect(manager.getOrCreate).toHaveBeenCalledWith("Alice Example");
  });
});
