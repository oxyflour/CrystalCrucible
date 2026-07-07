# Hermes VLM Injection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inject independent `HERMES_VLM_*` manager config into each Hermes session as `auxiliary.vision` without changing existing main-model behavior.

**Architecture:** Parse VLM manager env into a dedicated `HermesVisionConfig`, map known providers to provider-native env aliases, write custom secrets through `${ENV}` references, and extend session provisioning so `.env` and `config.yaml` are updated together. Keep parsing and YAML-writing separate so the process manager stays thin and tests stay focused.

**Tech Stack:** Next.js server runtime, TypeScript, Vitest, filesystem-based Hermes session provisioning

---

## File Structure

- Create: `apps/next/src/lib/hermes/vision-config.ts`
  Own `HermesVisionConfig`, normalization, provider-env mapping, and `auxiliary.vision` YAML writer.
- Create: `apps/next/src/lib/hermes/vision-config.test.ts`
  Cover normalization and `auxiliary.vision` YAML updates.
- Modify: `apps/next/src/lib/hermes/manager.ts`
  Parse `HERMES_VLM_*` env vars into `HermesVisionConfig`.
- Modify: `apps/next/src/lib/hermes/process-manager-types.ts`
  Thread `visionConfig` through manager options.
- Modify: `apps/next/src/lib/hermes/process-manager.ts`
  Store normalized `visionConfig` and pass it into provisioning.
- Modify: `apps/next/src/lib/hermes/session-provisioner.ts`
  Merge VLM env values into session `.env` and write `auxiliary.vision`.
- Modify: `apps/next/src/lib/hermes/process-env.ts`
  Treat `HERMES_VLM_*` as managed env keys so stale values are removed and raw manager vars do not leak.
- Modify: `apps/next/src/lib/hermes/manager.test.ts`
  Add env-parsing coverage for `HERMES_VLM_*`.
- Modify: `apps/next/src/lib/hermes/session-provisioner.test.ts`
  Verify session `.env` plus `auxiliary.vision` output.
- Modify: `apps/next/src/lib/hermes/process-manager.test.ts`
  Verify end-to-end session home output and managed env filtering.

### Task 1: Add Dedicated VLM Config Module

**Files:**
- Create: `apps/next/src/lib/hermes/vision-config.ts`
- Test: `apps/next/src/lib/hermes/vision-config.test.ts`

- [ ] **Step 1: Write the failing test for normalization and YAML writing**

```ts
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
  it("trims optional values and keeps known provider env aliases", () => {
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

    await expect(readFile(configPath, "utf8")).resolves.toContain("  vision:");
    await expect(readFile(configPath, "utf8")).resolves.toContain("    model: 'qwen-vl'");
    await expect(readFile(configPath, "utf8")).resolves.toContain(
      "    api_key: '${HERMES_VLM_API_KEY}'",
    );
    await expect(readFile(configPath, "utf8")).resolves.toContain(
      "  web_extract:",
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/vision-config.test.ts`
Expected: FAIL with module-not-found errors for `./vision-config`

- [ ] **Step 3: Write minimal VLM config module**

```ts
export type HermesVisionConfig = {
  provider?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  env?: Record<string, string>;
};

export function normalizeVisionConfig(config: HermesVisionConfig | undefined): HermesVisionConfig {
  // trim strings, map deepseek/openrouter/openai to provider-native env vars,
  // fall back to { apiKey: "${HERMES_VLM_API_KEY}" } for custom endpoints
}

export async function writeHermesVisionConfig(
  configPath: string,
  config: HermesVisionConfig,
): Promise<void> {
  // upsert auxiliary.vision while preserving unrelated auxiliary sections
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/vision-config.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/next/src/lib/hermes/vision-config.ts apps/next/src/lib/hermes/vision-config.test.ts
git commit -m "feat: add hermes vision config helpers"
```

### Task 2: Parse `HERMES_VLM_*` in Manager Runtime Config

**Files:**
- Modify: `apps/next/src/lib/hermes/manager.ts`
- Modify: `apps/next/src/lib/hermes/process-manager-types.ts`
- Test: `apps/next/src/lib/hermes/manager.test.ts`

- [ ] **Step 1: Write the failing manager env parsing test**

```ts
it("reads independent HERMES_VLM settings from the manager env", () => {
  const config = getHermesRuntimeConfigFromEnv(env({
    HERMES_MODEL: "deepseek-chat",
    HERMES_MODEL_PROVIDER: "deepseek",
    HERMES_MODEL_API_KEY: "model-key",
    HERMES_VLM_PROVIDER: "openrouter",
    HERMES_VLM_MODEL: "openai/gpt-4.1-mini",
    HERMES_VLM_BASE_URL: "https://openrouter.ai/api/v1",
    HERMES_VLM_API_KEY: "vision-key",
  }));

  expect(config.visionConfig).toEqual({
    provider: "openrouter",
    model: "openai/gpt-4.1-mini",
    baseUrl: "https://openrouter.ai/api/v1",
    env: {
      OPENROUTER_API_KEY: "vision-key",
      OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
    },
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/manager.test.ts`
Expected: FAIL because `visionConfig` is missing from runtime config

- [ ] **Step 3: Add runtime parsing and option threading**

```ts
export type HermesRuntimeConfig = {
  // existing fields...
  visionConfig?: HermesVisionConfig;
};

export function getHermesRuntimeConfigFromEnv(env: NodeJS.ProcessEnv): HermesRuntimeConfig {
  return {
    // existing fields...
    modelConfig: getHermesModelConfigFromEnv(env),
    visionConfig: getHermesVisionConfigFromEnv(env),
  };
}

export function getHermesVisionConfigFromEnv(env: NodeJS.ProcessEnv): HermesVisionConfig {
  return normalizeVisionConfig({
    provider: env.HERMES_VLM_PROVIDER,
    model: env.HERMES_VLM_MODEL,
    baseUrl: env.HERMES_VLM_BASE_URL,
    apiKey: env.HERMES_VLM_API_KEY,
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/manager.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/next/src/lib/hermes/manager.ts apps/next/src/lib/hermes/process-manager-types.ts apps/next/src/lib/hermes/manager.test.ts
git commit -m "feat: parse hermes vlm manager config"
```

### Task 3: Wire VLM Config Through Session Provisioning

**Files:**
- Modify: `apps/next/src/lib/hermes/process-manager.ts`
- Modify: `apps/next/src/lib/hermes/session-provisioner.ts`
- Test: `apps/next/src/lib/hermes/session-provisioner.test.ts`

- [ ] **Step 1: Write the failing provisioning test**

```ts
it("writes auxiliary vision config and mapped VLM env values into the session home", async () => {
  const dataDir = await tempDir();

  await provisionHermesSession({
    dataDir,
    slug: "alice",
    host: "127.0.0.1",
    allocatePort: async () => 18765,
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

  const config = await readFile(path.join(dataDir, "alice", "config.yaml"), "utf8");
  expect(config).toContain("auxiliary:");
  expect(config).toContain("  vision:");
  expect(config).toContain("    provider: 'openrouter'");
  expect(config).toContain("    model: 'openai/gpt-4.1-mini'");

  const envFile = await readFile(path.join(dataDir, "alice", ".env"), "utf8");
  expect(envFile).toContain("OPENROUTER_API_KEY=vision-key");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/session-provisioner.test.ts`
Expected: FAIL because `visionConfig` is not accepted or written

- [ ] **Step 3: Extend provisioning with VLM config**

```ts
export async function provisionHermesSession({
  // existing args...
  visionConfig,
}: {
  // existing args...
  visionConfig?: HermesVisionConfig;
}): Promise<HermesSessionProvision> {
  const normalizedVision = normalizeVisionConfig(visionConfig);
  const envValues = {
    // existing values...
    ...modelConfig.env,
    ...normalizedVision.env,
  };

  await writeHermesEnvFile(path.join(homeDir, ".env"), envValues);
  await writeHermesModelConfig(configPath, modelConfig);
  await writeHermesVisionConfig(configPath, normalizedVision);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/session-provisioner.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/next/src/lib/hermes/process-manager.ts apps/next/src/lib/hermes/session-provisioner.ts apps/next/src/lib/hermes/session-provisioner.test.ts
git commit -m "feat: write hermes vision config into session homes"
```

### Task 4: Prevent Raw Manager VLM Env Leakage and Verify End-to-End Behavior

**Files:**
- Modify: `apps/next/src/lib/hermes/process-env.ts`
- Modify: `apps/next/src/lib/hermes/process-manager.test.ts`

- [ ] **Step 1: Write the failing process-manager test**

```ts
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

    expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_PROVIDER");
    expect(spawn.mock.calls[0][2].env).not.toHaveProperty("HERMES_VLM_API_KEY");
    expect(spawn.mock.calls[0][2].env).toMatchObject({
      OPENROUTER_API_KEY: "vision-key",
    });
  } finally {
    // restore env vars
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/process-manager.test.ts`
Expected: FAIL because `process-env.ts` does not strip `HERMES_VLM_*`

- [ ] **Step 3: Update managed env filtering and process-manager wiring**

```ts
const MANAGED_HERMES_ENV_KEYS = new Set([
  // existing keys...
  "HERMES_VLM_PROVIDER",
  "HERMES_VLM_MODEL",
  "HERMES_VLM_BASE_URL",
  "HERMES_VLM_API_KEY",
]);
```

```ts
this.visionConfig = normalizeVisionConfig(options.visionConfig);

const provision = await provisionHermesSession({
  // existing args...
  visionConfig: this.visionConfig,
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/process-manager.test.ts`
Expected: PASS

- [ ] **Step 5: Run focused regression suite**

Run: `pnpm --dir apps/next vitest run src/lib/hermes/vision-config.test.ts src/lib/hermes/manager.test.ts src/lib/hermes/session-provisioner.test.ts src/lib/hermes/process-manager.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/next/src/lib/hermes/process-env.ts apps/next/src/lib/hermes/process-manager.ts apps/next/src/lib/hermes/process-manager.test.ts
git commit -m "feat: inject hermes vlm config on startup"
```
