import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeModelConfig, writeHermesModelConfig } from "./model-config";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-model-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("normalizeModelConfig", () => {
  it("trims optional model fields and drops empty env values", () => {
    expect(
      normalizeModelConfig({
        defaultModel: " deepseek-chat ",
        provider: " deepseek ",
        baseUrl: " ",
        env: {
          DEEPSEEK_API_KEY: "test-key",
          EMPTY: "",
        },
      }),
    ).toEqual({
      defaultModel: "deepseek-chat",
      provider: "deepseek",
      baseUrl: undefined,
      env: {
        DEEPSEEK_API_KEY: "test-key",
      },
    });
  });
});

describe("writeHermesModelConfig", () => {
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
});
