import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { provisionHermesSession } from "./session-provisioner";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-provision-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("provisionHermesSession", () => {
  it("creates a per-user home with gateway env, model config, logs, and session credentials", async () => {
    const dataDir = await tempDir();

    const provision = await provisionHermesSession({
      dataDir,
      slug: "alice",
      host: "127.0.0.1",
      allocatePort: async () => 18765,
      modelConfig: {
        defaultModel: "deepseek-chat",
        provider: "deepseek",
        baseUrl: "https://api.deepseek.com",
        env: {
          DEEPSEEK_API_KEY: "test-key",
        },
      },
      gatewayAllowAllUsers: "false",
    });

    expect(provision).toMatchObject({
      homeDir: path.join(dataDir, "alice"),
      port: 18765,
      modelName: "alice",
      baseUrl: "http://127.0.0.1:18765/v1",
      logPaths: {
        stdout: path.join(dataDir, "alice", "logs", "supervisor.stdout.log"),
        stderr: path.join(dataDir, "alice", "logs", "supervisor.stderr.log"),
      },
    });
    expect(provision.apiKey).toHaveLength(64);
    expect(provision.envValues).toMatchObject({
      API_SERVER_PORT: "18765",
      API_SERVER_MODEL_NAME: "alice",
      GATEWAY_ALLOW_ALL_USERS: "false",
      DEEPSEEK_API_KEY: "test-key",
    });
    await expect(readFile(path.join(dataDir, "alice", ".env"), "utf8")).resolves.toContain(
      "API_SERVER_PORT=18765",
    );
    await expect(readFile(path.join(dataDir, "alice", "config.yaml"), "utf8")).resolves.toContain(
      "default: 'deepseek-chat'",
    );
  });
});
