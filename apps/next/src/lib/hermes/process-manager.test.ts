import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HermesProcessManager,
  type HermesChildProcess,
  type SpawnLike,
  writeHermesEnvFile,
  writeHermesModelConfig,
} from "./process-manager";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-manager-"));
  tempDirs.push(dir);
  return dir;
}

function createFakeChild(pid: number) {
  const child = new EventEmitter() as EventEmitter &
    HermesChildProcess & {
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
      killed: boolean;
      exitCode: number | null;
      kill: NonNullable<HermesChildProcess["kill"]>;
    };
  child.pid = pid;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.exitCode = null;
  child.kill = vi.fn<NonNullable<HermesChildProcess["kill"]>>((signal) => {
    child.killed = true;
    queueMicrotask(() => child.emit("exit", null, typeof signal === "string" ? signal : null));
    return true;
  });
  return child;
}

async function waitForFileContaining(filePath: string, text: string) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const content = await readFile(filePath, "utf8");
      if (content.includes(text)) {
        return;
      }
    } catch {
      // Keep polling until the stream has flushed the file.
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${filePath} to contain ${text}`);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("HermesProcessManager", () => {
  it("starts a new user by spawning the Python supervisor for Hermes gateway", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1234);
    const spawn = vi.fn<SpawnLike>(() => child);

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      idleSeconds: 42,
      allocatePort: async () => 18765,
      spawn,
      fetch: async () =>
        new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    const session = await manager.getOrCreate("Alice Example");

    expect(session.userId).toBe("Alice Example");
    expect(session.port).toBe(18765);
    expect(session.baseUrl).toBe("http://127.0.0.1:18765/v1");
    expect(session.logPaths).toEqual({
      stdout: path.join(dataDir, "alice-example", "logs", "supervisor.stdout.log"),
      stderr: path.join(dataDir, "alice-example", "logs", "supervisor.stderr.log"),
    });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0][0]).toBe("uv");
    expect(spawn.mock.calls[0][1]).toEqual([
      "run",
      "python",
      "/repo/apps/hermes/supervisor.py",
      "--home",
      path.join(dataDir, "alice-example"),
      "--host",
      "127.0.0.1",
      "--port",
      "18765",
      "--api-key",
      session.apiKey,
      "--model-name",
      "alice-example",
      "--idle-seconds",
      "42",
      "--",
      "uv",
      "run",
      "hermes",
      "gateway",
      "run",
      "--replace",
      "--force",
      "--accept-hooks",
    ]);
    expect(spawn.mock.calls[0][2]).toMatchObject({
      cwd: "/repo/apps/hermes",
      stdio: ["pipe", "pipe", "pipe"],
    });

    const envPath = path.join(dataDir, "alice-example", ".env");
    await expect(readFile(envPath, "utf8")).resolves.toContain("API_SERVER_PORT=18765");
    await expect(readFile(envPath, "utf8")).resolves.toContain("GATEWAY_ALLOW_ALL_USERS=true");
    child.stdout.write("gateway stdout\n");
    child.stderr.write("gateway stderr\n");
    child.emit("exit", 0, null);
    await waitForFileContaining(session.logPaths.stdout, "gateway stdout");
    await waitForFileContaining(session.logPaths.stderr, "gateway stderr");
  });

  it("writes shared model provider settings into each user home", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1240);
    const spawn = vi.fn<SpawnLike>(() => child);

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      workspaceDir: "/repo",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      allocatePort: async () => 18770,
      spawn,
      fetch: async () => new Response("{}", { status: 200 }),
      modelConfig: {
        defaultModel: "deepseek-chat",
        provider: "deepseek",
        baseUrl: "https://api.deepseek.com",
        env: {
          DEEPSEEK_API_KEY: "test-key",
          DEEPSEEK_BASE_URL: "https://api.deepseek.com",
        },
      },
    });

    await manager.getOrCreate("model user");

    const homeDir = path.join(dataDir, "model-user");
    const config = await readFile(path.join(homeDir, "config.yaml"), "utf8");
    expect(config).toContain("model:");
    expect(config).toContain("  default: 'deepseek-chat'");
    expect(config).toContain("  provider: 'deepseek'");
    expect(config).toContain("  base_url: 'https://api.deepseek.com'");
    expect(config).toContain("terminal:");
    expect(config).toContain("  cwd: '/repo'");
    await expect(readFile(path.join(homeDir, ".env"), "utf8")).resolves.toContain(
      "DEEPSEEK_API_KEY=test-key",
    );
    await expect(readFile(path.join(homeDir, ".env"), "utf8")).resolves.toContain(
      "DEEPSEEK_BASE_URL=https://api.deepseek.com",
    );
    expect(spawn.mock.calls[0][2].env).toMatchObject({
      DEEPSEEK_API_KEY: "test-key",
      DEEPSEEK_BASE_URL: "https://api.deepseek.com",
      HERMES_INFERENCE_PROVIDER: "deepseek",
    });
    child.emit("exit", 0, null);
  });

  it("does not leak stale managed provider env from the Next process into Hermes", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1241);
    const spawn = vi.fn<SpawnLike>(() => child);
    const originalOpenAiKey = process.env.OPENAI_API_KEY;
    const originalOpenAiBase = process.env.OPENAI_API_BASE;
    process.env.OPENAI_API_KEY = "stale-openai-key";
    process.env.OPENAI_API_BASE = "https://stale.example";

    try {
      const manager = new HermesProcessManager({
        dataDir,
        hermesAppDir: "/repo/apps/hermes",
        supervisorPath: "/repo/apps/hermes/supervisor.py",
        allocatePort: async () => 18771,
        spawn,
        fetch: async () => new Response("{}", { status: 200 }),
        modelConfig: {
          defaultModel: "deepseek-chat",
          provider: "deepseek",
          baseUrl: "https://api.deepseek.com",
          env: {
            DEEPSEEK_API_KEY: "test-key",
            DEEPSEEK_BASE_URL: "https://api.deepseek.com",
          },
        },
      });

      await manager.getOrCreate("clean child env");

      expect(spawn.mock.calls[0][2].env).toMatchObject({
        DEEPSEEK_API_KEY: "test-key",
        DEEPSEEK_BASE_URL: "https://api.deepseek.com",
        HERMES_INFERENCE_PROVIDER: "deepseek",
      });
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("OPENAI_API_KEY");
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("OPENAI_API_BASE");
      child.emit("exit", 0, null);
    } finally {
      if (originalOpenAiKey === undefined) {
        delete process.env.OPENAI_API_KEY;
      } else {
        process.env.OPENAI_API_KEY = originalOpenAiKey;
      }
      if (originalOpenAiBase === undefined) {
        delete process.env.OPENAI_API_BASE;
      } else {
        process.env.OPENAI_API_BASE = originalOpenAiBase;
      }
    }
  });

  it("does not leak raw HERMES_VLM manager env vars into the child process", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1242);
    const spawn = vi.fn<SpawnLike>(() => child);
    const originalVisionProvider = process.env.HERMES_VLM_PROVIDER;
    const originalVisionModel = process.env.HERMES_VLM_MODEL;
    const originalVisionBaseUrl = process.env.HERMES_VLM_BASE_URL;
    const originalVisionApiKey = process.env.HERMES_VLM_API_KEY;
    process.env.HERMES_VLM_PROVIDER = "openrouter";
    process.env.HERMES_VLM_MODEL = "openai/gpt-4.1-mini";
    process.env.HERMES_VLM_BASE_URL = "https://openrouter.ai/api/v1";
    process.env.HERMES_VLM_API_KEY = "stale-vision-key";

    try {
      const manager = new HermesProcessManager({
        dataDir,
        hermesAppDir: "/repo/apps/hermes",
        supervisorPath: "/repo/apps/hermes/supervisor.py",
        allocatePort: async () => 18772,
        spawn,
        fetch: async () => new Response("{}", { status: 200 }),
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

      await manager.getOrCreate("vision child env");

      const config = await readFile(path.join(dataDir, "vision-child-env", "config.yaml"), "utf8");
      expect(config).toContain("auxiliary:");
      expect(config).toContain("  vision:");
      expect(spawn.mock.calls[0][2].env).toMatchObject({
        OPENROUTER_API_KEY: "vision-key",
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
      });
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_PROVIDER");
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_MODEL");
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_BASE_URL");
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_API_KEY");
      child.emit("exit", 0, null);
    } finally {
      if (originalVisionProvider === undefined) {
        delete process.env.HERMES_VLM_PROVIDER;
      } else {
        process.env.HERMES_VLM_PROVIDER = originalVisionProvider;
      }
      if (originalVisionModel === undefined) {
        delete process.env.HERMES_VLM_MODEL;
      } else {
        process.env.HERMES_VLM_MODEL = originalVisionModel;
      }
      if (originalVisionBaseUrl === undefined) {
        delete process.env.HERMES_VLM_BASE_URL;
      } else {
        process.env.HERMES_VLM_BASE_URL = originalVisionBaseUrl;
      }
      if (originalVisionApiKey === undefined) {
        delete process.env.HERMES_VLM_API_KEY;
      } else {
        process.env.HERMES_VLM_API_KEY = originalVisionApiKey;
      }
    }
  });

  it("removes stale managed provider env from existing user homes", async () => {
    const dir = await tempDir();
    const envPath = path.join(dir, ".env");
    await writeFile(
      envPath,
      [
        "API_SERVER_PORT=old",
        "OPENAI_API_KEY=old-openai-key",
        "OPENAI_API_BASE=https://old.example",
        "HERMES_INFERENCE_PROVIDER=custom",
        "CUSTOM_USER_SETTING=keep",
        "",
      ].join("\n"),
      "utf8",
    );

    await writeHermesEnvFile(envPath, {
      API_SERVER_PORT: "18770",
      HERMES_INFERENCE_PROVIDER: "deepseek",
      DEEPSEEK_API_KEY: "test-key",
      DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    });

    await expect(readFile(envPath, "utf8")).resolves.toBe(
      [
        "API_SERVER_PORT=18770",
        "HERMES_INFERENCE_PROVIDER=deepseek",
        "CUSTOM_USER_SETTING=keep",
        "DEEPSEEK_API_KEY=test-key",
        "DEEPSEEK_BASE_URL=https://api.deepseek.com",
        "",
      ].join("\n"),
    );
  });

  it("updates the model section without replacing unrelated config", async () => {
    const dir = await tempDir();
    const configPath = path.join(dir, "config.yaml");
    await writeFile(
      configPath,
      [
        "display:",
        "  compact: true",
        "model:",
        "  default: 'old-model'",
        "  context_length: 32768",
        "agent:",
        "  max_turns: 12",
        "",
      ].join("\n"),
      "utf8",
    );

    await writeHermesModelConfig(configPath, {
      defaultModel: "new-model",
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
    });

    await expect(readFile(configPath, "utf8")).resolves.toBe(
      [
        "display:",
        "  compact: true",
        "model:",
        "  default: 'new-model'",
        "  context_length: 32768",
        "  provider: 'openrouter'",
        "  base_url: 'https://openrouter.ai/api/v1'",
        "agent:",
        "  max_turns: 12",
        "",
      ].join("\n"),
    );
  });

  it("feeds keepalive to an existing user process on reuse", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1235);
    const writes: string[] = [];
    child.stdin.write = ((chunk: string | Buffer) => {
      writes.push(String(chunk));
      return true;
    }) as typeof child.stdin.write;

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      allocatePort: async () => 18766,
      spawn: vi.fn<SpawnLike>(() => child),
      fetch: async () => new Response("{}", { status: 200 }),
    });

    await manager.getOrCreate("bob");
    await manager.getOrCreate("bob");

    expect(writes).toEqual(["ping\n"]);
    child.emit("exit", 0, null);
  });

  it("deduplicates concurrent starts for the same user", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1238);
    const spawn = vi.fn<SpawnLike>(() => child);
    let resolvePort: (port: number) => void = () => undefined;
    const port = new Promise<number>((resolve) => {
      resolvePort = resolve;
    });

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      allocatePort: async () => port,
      spawn,
      fetch: async () => new Response("{}", { status: 200 }),
    });

    const first = manager.getOrCreate("same user");
    const second = manager.getOrCreate("same user");
    resolvePort(18769);
    const [firstSession, secondSession] = await Promise.all([first, second]);

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(firstSession).toBe(secondSession);
    expect(firstSession.port).toBe(18769);
    child.emit("exit", 0, null);
  });

  it("expands per-session placeholders in the supervisor command", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1236);
    const spawn = vi.fn<SpawnLike>(() => child);

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      allocatePort: async () => 18767,
      command: ["docker", "run", "-v", "{home}:/home/hermes", "-p", "{port}:{port}"],
      spawn,
      fetch: async () => new Response("{}", { status: 200 }),
    });

    await manager.getOrCreate("container user");

    expect(spawn.mock.calls[0][1].slice(-6)).toEqual([
      "docker",
      "run",
      "-v",
      `${path.join(dataDir, "container-user")}:/home/hermes`,
      "-p",
      "18767:18767",
    ]);
    child.emit("exit", 0, null);
  });

  it("rejects startup when the supervisor process emits an error", async () => {
    const dataDir = await tempDir();
    const child = createFakeChild(1237);
    const kill = child.kill;

    const manager = new HermesProcessManager({
      dataDir,
      hermesAppDir: "/repo/apps/hermes",
      supervisorPath: "/repo/apps/hermes/supervisor.py",
      allocatePort: async () => 18768,
      spawn: vi.fn<SpawnLike>(() => {
        queueMicrotask(() => child.emit("error", new Error("spawn uv ENOENT")));
        return child;
      }),
      fetch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return new Response("{}", { status: 503 });
      },
      healthPollMs: 1,
      startupTimeoutMs: 20,
    });

    await expect(manager.getOrCreate("broken")).rejects.toThrow("spawn uv ENOENT");
    expect(kill).toHaveBeenCalled();
    expect(manager.list()).toEqual([]);
  });
});
