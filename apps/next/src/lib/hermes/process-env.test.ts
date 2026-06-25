import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getUnmanagedProcessEnv, writeHermesEnvFile } from "./process-env";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-env-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("writeHermesEnvFile", () => {
  it("updates managed keys, removes stale managed provider keys, and preserves user settings", async () => {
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
});

describe("getUnmanagedProcessEnv", () => {
  it("strips Hermes-managed provider and gateway keys from a child process env", () => {
    expect(
      getUnmanagedProcessEnv({
        NODE_ENV: "test",
        PATH: "/bin",
        API_SERVER_KEY: "secret",
        OPENAI_API_KEY: "stale-openai-key",
        DEEPSEEK_API_KEY: "stale-deepseek-key",
        CUSTOM_USER_SETTING: "keep",
      }),
    ).toEqual({
      NODE_ENV: "test",
      PATH: "/bin",
      CUSTOM_USER_SETTING: "keep",
    });
  });
});
