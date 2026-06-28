import { describe, expect, it, vi } from "vitest";
import { launchHermesSupervisor, type SpawnLike } from "./supervisor-launcher";

describe("launchHermesSupervisor", () => {
  it("renders supervisor and gateway commands and spawns with a cleaned Hermes env", () => {
    const child = { killed: false, exitCode: null };
    const spawn = vi.fn<SpawnLike>(() => child);
    const originalOpenAiKey = process.env.OPENAI_API_KEY;
    const originalGitBashPath = process.env.HERMES_GIT_BASH_PATH;
    process.env.OPENAI_API_KEY = "stale-openai-key";
    process.env.HERMES_GIT_BASH_PATH = "/git/bash";

    try {
      const launch = launchHermesSupervisor({
        hermesAppDir: "/repo/apps/hermes",
        supervisorPath: "/repo/apps/hermes/supervisor.py",
        host: "127.0.0.1",
        idleSeconds: 42,
        pythonCommand: ["uv", "run", "python"],
        command: ["docker", "run", "-v", "{home}:/home/hermes", "-p", "{port}:{port}"],
        spawn,
        session: {
          homeDir: "/data/alice",
          port: 18765,
          apiKey: "session-key",
          modelName: "alice",
          modelEnv: {
            DEEPSEEK_API_KEY: "test-key",
          },
          provider: "deepseek",
        },
      });

      expect(launch).toEqual({
        child,
        executable: "uv",
        args: spawn.mock.calls[0][1],
      });
      expect(spawn).toHaveBeenCalledWith(
        "uv",
        [
          "run",
          "python",
          "/repo/apps/hermes/supervisor.py",
          "--home",
          "/data/alice",
          "--host",
          "127.0.0.1",
          "--port",
          "18765",
          "--api-key",
          "session-key",
          "--model-name",
          "alice",
          "--idle-seconds",
          "42",
          "--",
          "docker",
          "run",
          "-v",
          "/data/alice:/home/hermes",
          "-p",
          "18765:18765",
        ],
        expect.objectContaining({
          cwd: "/repo/apps/hermes",
          stdio: ["pipe", "pipe", "pipe"],
        }),
      );
      expect(spawn.mock.calls[0][2].env).toMatchObject({
        HERMES_HOME: "/data/alice",
        PYTHONPATH: expect.stringContaining("/repo/apps/hermes"),
        HERMES_GIT_BASH_PATH: "/git/bash",
        API_SERVER_PORT: "18765",
        API_SERVER_MODEL_NAME: "alice",
        DEEPSEEK_API_KEY: "test-key",
        HERMES_INFERENCE_PROVIDER: "deepseek",
      });
      expect(spawn.mock.calls[0][2].env).not.toHaveProperty("OPENAI_API_KEY");
    } finally {
      if (originalOpenAiKey === undefined) {
        delete process.env.OPENAI_API_KEY;
      } else {
        process.env.OPENAI_API_KEY = originalOpenAiKey;
      }
      if (originalGitBashPath === undefined) {
        delete process.env.HERMES_GIT_BASH_PATH;
      } else {
        process.env.HERMES_GIT_BASH_PATH = originalGitBashPath;
      }
    }
  });
});
