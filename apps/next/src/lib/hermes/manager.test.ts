import { describe, expect, it } from "vitest";
import {
  getHermesModelConfigFromEnv,
  getHermesRuntimeConfig,
  getHermesVisionConfigFromEnv,
} from "./manager";

describe("getHermesModelConfigFromEnv", () => {
  it("uses a two minute idle timeout by default", () => {
    const originalIdleSeconds = process.env.HERMES_IDLE_SECONDS;
    delete process.env.HERMES_IDLE_SECONDS;

    try {
      expect(getHermesRuntimeConfig().idleSeconds).toBe(2 * 60);
    } finally {
      if (originalIdleSeconds === undefined) {
        delete process.env.HERMES_IDLE_SECONDS;
      } else {
        process.env.HERMES_IDLE_SECONDS = originalIdleSeconds;
      }
    }
  });

  it("maps DeepSeek convenience config without copying OpenAI compatibility env", () => {
    const config = getHermesModelConfigFromEnv(env({
      HERMES_MODEL: "deepseek-chat",
      HERMES_MODEL_PROVIDER: "deepseek",
      HERMES_MODEL_BASE_URL: "https://api.deepseek.com",
      HERMES_MODEL_API_KEY: "model-key",
      OPENAI_API_KEY: "stale-openai-key",
      OPENAI_API_BASE: "https://stale.example",
    }));

    expect(config).toMatchObject({
      defaultModel: "deepseek-chat",
      provider: "deepseek",
      baseUrl: "https://api.deepseek.com",
      env: {
        HERMES_INFERENCE_PROVIDER: "deepseek",
        DEEPSEEK_API_KEY: "model-key",
        DEEPSEEK_BASE_URL: "https://api.deepseek.com",
      },
    });
    expect(config.env).not.toHaveProperty("OPENAI_API_KEY");
    expect(config.env).not.toHaveProperty("OPENAI_API_BASE");
  });

  it("supports custom OpenAI-compatible providers through explicit env keys", () => {
    const config = getHermesModelConfigFromEnv(env({
      HERMES_MODEL: "custom-model",
      HERMES_MODEL_PROVIDER: "custom",
      HERMES_MODEL_BASE_URL: "https://openai-compatible.example/v1",
      HERMES_MODEL_API_KEY: "model-key",
      HERMES_PROVIDER_ENV_KEYS: "OPENAI_API_KEY",
      DEEPSEEK_API_KEY: "stale-deepseek-key",
    }));

    expect(config).toMatchObject({
      defaultModel: "custom-model",
      provider: "custom",
      baseUrl: "https://openai-compatible.example/v1",
      env: {
        HERMES_INFERENCE_PROVIDER: "custom",
        OPENAI_API_KEY: "model-key",
      },
    });
    expect(config.env).not.toHaveProperty("DEEPSEEK_API_KEY");
    expect(config.env).not.toHaveProperty("OPENAI_API_BASE");
  });

  it("maps OpenAI convenience config to OPENAI_API_KEY without OPENAI_API_BASE", () => {
    const config = getHermesModelConfigFromEnv(env({
      HERMES_MODEL: "gpt-4.1",
      HERMES_MODEL_PROVIDER: "openai",
      HERMES_MODEL_BASE_URL: "https://api.openai.com/v1",
      HERMES_MODEL_API_KEY: "model-key",
    }));

    expect(config.env).toMatchObject({
      HERMES_INFERENCE_PROVIDER: "openai",
      OPENAI_API_KEY: "model-key",
    });
    expect(config.env).not.toHaveProperty("OPENAI_API_BASE");
  });

  it("reads independent HERMES_VLM settings from the manager env", () => {
    const config = getHermesVisionConfigFromEnv(env({
      HERMES_VLM_PROVIDER: "openrouter",
      HERMES_VLM_MODEL: "openai/gpt-4.1-mini",
      HERMES_VLM_BASE_URL: "https://openrouter.ai/api/v1",
      HERMES_VLM_API_KEY: "vision-key",
    }));

    expect(config).toEqual({
      provider: "openrouter",
      model: "openai/gpt-4.1-mini",
      baseUrl: "https://openrouter.ai/api/v1",
      env: {
        OPENROUTER_API_KEY: "vision-key",
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
      },
    });
  });
});

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}
