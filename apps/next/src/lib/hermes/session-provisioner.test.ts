import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
      frontendTools: {
        baseUrl: "http://127.0.0.1:3000",
      },
      modelConfig: {
        defaultModel: "deepseek-chat",
        provider: "deepseek",
        baseUrl: "https://api.deepseek.com",
        env: {
          DEEPSEEK_API_KEY: "test-key",
        },
      },
      workspaceDir: "C:\\repo\\workspace",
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
    await expect(readFile(path.join(dataDir, "alice", "config.yaml"), "utf8")).resolves.toContain(
      "copilotkit_frontend:",
    );
    const config = await readFile(path.join(dataDir, "alice", "config.yaml"), "utf8");
    expect(config).toContain(
      "url: 'http://127.0.0.1:3000/api/hermes/frontend-tools/mcp/sse?userId=alice'",
    );
    expect(config).toContain("transport: 'sse'");
    expect(config).toContain("Authorization: 'Bearer ");
    expect(config).not.toContain("command:");
    expect(config).not.toContain("args:");
    expect(config).not.toContain("HERMES_FRONTEND_TOOLS_TOKEN");
    await expect(readFile(path.join(dataDir, "alice", "config.yaml"), "utf8")).resolves.toContain(
      "platform_toolsets:",
    );
    await expect(readFile(path.join(dataDir, "alice", "config.yaml"), "utf8")).resolves.toContain(
      "    - 'terminal'",
    );
    await expect(readFile(path.join(dataDir, "alice", "config.yaml"), "utf8")).resolves.toContain(
      "  cwd: 'C:/repo/workspace'",
    );
    expect(provision.frontendTools).toMatchObject({
      baseUrl: "http://127.0.0.1:3000",
      userId: "alice",
    });
    expect(provision.frontendTools?.token).toHaveLength(64);
  });

  it("reuses an existing frontend MCP token across reprovisioning", async () => {
    const dataDir = await tempDir();
    const configDir = path.join(dataDir, "alice");
    await mkdir(configDir, { recursive: true });
    await writeFile(
      path.join(configDir, "config.yaml"),
      [
        "mcp_servers:",
        "  copilotkit_frontend:",
        "    env:",
        "      HERMES_FRONTEND_TOOLS_USER_ID: 'alice'",
        "      HERMES_FRONTEND_TOOLS_TOKEN: 'stable-token'",
        "",
      ].join("\n"),
      "utf8",
    );

    const provision = await provisionHermesSession({
      dataDir,
      slug: "alice",
      host: "127.0.0.1",
      allocatePort: async () => 18765,
      frontendTools: {
        baseUrl: "http://127.0.0.1:3000",
      },
      modelConfig: {},
      userId: "alice",
    });

    expect(provision.frontendTools?.token).toBe("stable-token");
    await expect(readFile(path.join(configDir, "config.yaml"), "utf8")).resolves.toContain(
      "Authorization: 'Bearer stable-token'",
    );
  });

  it("writes auxiliary vision config and mapped VLM env values into the session home", async () => {
    const dataDir = await tempDir();

    await provisionHermesSession({
      dataDir,
      slug: "vision-user",
      host: "127.0.0.1",
      allocatePort: async () => 18766,
      modelConfig: {},
      visionConfig: {
        provider: "openrouter",
        model: "openai/gpt-4.1-mini",
        baseUrl: "https://openrouter.ai/api/v1",
        env: {
          OPENROUTER_API_KEY: "vision-key",
          OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
        },
      },
    });

    const config = await readFile(path.join(dataDir, "vision-user", "config.yaml"), "utf8");
    expect(config).toContain("auxiliary:");
    expect(config).toContain("  vision:");
    expect(config).toContain("    provider: 'openrouter'");
    expect(config).toContain("    model: 'openai/gpt-4.1-mini'");
    expect(config).toContain("    base_url: 'https://openrouter.ai/api/v1'");

    const envFile = await readFile(path.join(dataDir, "vision-user", ".env"), "utf8");
    expect(envFile).toContain("OPENROUTER_API_KEY=vision-key");
    expect(envFile).toContain("OPENROUTER_BASE_URL=https://openrouter.ai/api/v1");
  });
});
