import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  normalizeVisionConfig,
  writeHermesVisionConfig,
  type HermesVisionConfig,
} from "./vision-config";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-vision-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("normalizeVisionConfig", () => {
  it("trims optional values and maps known providers to native env aliases", () => {
    expect(
      normalizeVisionConfig({
        provider: " deepseek ",
        model: " deepseek-vl ",
        baseUrl: " https://api.deepseek.com ",
        apiKey: "vision-key",
      }),
    ).toEqual({
      provider: "deepseek",
      model: "deepseek-vl",
      baseUrl: "https://api.deepseek.com",
      env: {
        DEEPSEEK_API_KEY: "vision-key",
        DEEPSEEK_BASE_URL: "https://api.deepseek.com",
      },
    } satisfies HermesVisionConfig);
  });
});

describe("writeHermesVisionConfig", () => {
  it("creates auxiliary.vision without replacing unrelated auxiliary config", async () => {
    const dir = await tempDir();
    const configPath = path.join(dir, "config.yaml");
    await writeFile(
      configPath,
      [
        "auxiliary:",
        "  web_extract:",
        "    provider: 'openrouter'",
        "agent:",
        "  max_turns: 12",
        "",
      ].join("\n"),
      "utf8",
    );

    await writeHermesVisionConfig(configPath, {
      provider: "custom",
      model: "qwen-vl",
      baseUrl: "https://vision.example/v1",
      apiKey: "${HERMES_VLM_API_KEY}",
    });

    const config = await readFile(configPath, "utf8");
    expect(config).toContain("auxiliary:");
    expect(config).toContain("  vision:");
    expect(config).toContain("    provider: 'custom'");
    expect(config).toContain("    model: 'qwen-vl'");
    expect(config).toContain("    base_url: 'https://vision.example/v1'");
    expect(config).toContain("    api_key: '${HERMES_VLM_API_KEY}'");
    expect(config).toContain("  web_extract:");
    expect(config).toContain("    provider: 'openrouter'");
    expect(config).toContain("agent:");
  });
});
