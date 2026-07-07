import path from "node:path";
import {
  HermesProcessManager,
  type HermesModelConfig,
  type ManagedHermesSession,
} from "./process-manager";
import { DEFAULT_IDLE_SECONDS } from "./defaults";
import type { HermesFrontendToolsMcpConfig } from "./mcp-config";
import { normalizeVisionConfig, type HermesVisionConfig } from "./vision-config";

type HermesManagerGlobal = typeof globalThis & {
  __crystalHermesManager?: HermesProcessManager;
};

export type PublicHermesSession = {
  userId: string;
  slug: string;
  homeDir: string;
  host: string;
  port: number;
  baseUrl: string;
  modelName: string;
  pid: number | null;
  logPaths: {
    stdout: string;
    stderr: string;
  };
  lastSeen: string;
  idleSeconds: number;
};

export type HermesRuntimeConfig = {
  dataDir: string;
  hermesAppDir: string;
  workspaceDir: string;
  supervisorPath: string;
  host: string;
  idleSeconds: number;
  pythonExecutable?: string;
  pythonCommand?: string[];
  command?: string[];
  modelConfig?: HermesModelConfig;
  visionConfig?: HermesVisionConfig;
  frontendTools?: Omit<HermesFrontendToolsMcpConfig, "userId" | "token">;
};

const DEFAULT_COMMAND = [
  "uv",
  "run",
  "hermes",
  "gateway",
  "run",
  "--replace",
  "--force",
  "--accept-hooks",
];

export function getHermesManager(): HermesProcessManager {
  const globalForHermes = globalThis as HermesManagerGlobal;
  if (!globalForHermes.__crystalHermesManager) {
    const config = getHermesRuntimeConfig();
    globalForHermes.__crystalHermesManager = new HermesProcessManager({
      dataDir: config.dataDir,
      hermesAppDir: config.hermesAppDir,
      workspaceDir: config.workspaceDir,
      supervisorPath: config.supervisorPath,
      host: config.host,
      idleSeconds: config.idleSeconds,
      pythonExecutable: config.pythonExecutable,
      pythonCommand: config.pythonCommand,
      command: config.command,
      modelConfig: config.modelConfig,
      visionConfig: config.visionConfig,
      frontendTools: config.frontendTools,
    });
  }

  return globalForHermes.__crystalHermesManager;
}

export function getHermesRuntimeConfig(): HermesRuntimeConfig {
  const appRoot = resolveAppRoot();
  const repoRoot = path.resolve(appRoot, "../..");
  const hermesAppDir = process.env.HERMES_APP_DIR ?? path.join(repoRoot, "apps", "hermes");
  const supervisorPath =
    process.env.HERMES_SUPERVISOR_PATH ?? path.join(hermesAppDir, "supervisor.py");

  return {
    dataDir: process.env.HERMES_MANAGER_DATA_DIR ?? path.join(repoRoot, "data", "hermes-users"),
    hermesAppDir,
    workspaceDir: repoRoot,
    supervisorPath,
    host: process.env.HERMES_API_HOST ?? "127.0.0.1",
    idleSeconds: readPositiveInteger(process.env.HERMES_IDLE_SECONDS, DEFAULT_IDLE_SECONDS),
    pythonExecutable: process.env.PYTHON,
    pythonCommand: parseOptionalCommand(process.env.HERMES_SUPERVISOR_COMMAND_JSON),
    command: parseCommand(process.env.HERMES_GATEWAY_COMMAND_JSON),
    modelConfig: getHermesModelConfigFromEnv(process.env),
    visionConfig: getHermesVisionConfigFromEnv(process.env),
    frontendTools: getFrontendToolsRuntimeConfig(),
  };
}

function getFrontendToolsRuntimeConfig(): Omit<HermesFrontendToolsMcpConfig, "userId" | "token"> {
  return {
    baseUrl:
      process.env.HERMES_FRONTEND_TOOLS_BASE_URL ??
      `http://127.0.0.1:${process.env.PORT ?? "3000"}`,
  };
}

export function getHermesModelConfigFromEnv(env: NodeJS.ProcessEnv): HermesModelConfig {
  const provider = env.HERMES_MODEL_PROVIDER?.trim();
  const baseUrl = env.HERMES_MODEL_BASE_URL;
  const providerEnv = collectProviderEnv(env, provider);

  if (provider && !providerEnv.HERMES_INFERENCE_PROVIDER) {
    providerEnv.HERMES_INFERENCE_PROVIDER = provider;
  }
  applyProviderEnvAliases(provider, baseUrl, env, providerEnv);

  return {
    defaultModel: env.HERMES_MODEL ?? env.HERMES_DEFAULT_MODEL,
    provider,
    baseUrl,
    env: providerEnv,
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

export function toPublicSession(
  session: ManagedHermesSession,
  idleSeconds = getHermesManager().getIdleSeconds(),
): PublicHermesSession {
  return {
    userId: session.userId,
    slug: session.slug,
    homeDir: session.homeDir,
    host: session.host,
    port: session.port,
    baseUrl: session.baseUrl,
    modelName: session.modelName,
    pid: session.child.pid ?? null,
    logPaths: session.logPaths,
    lastSeen: new Date(session.lastSeen).toISOString(),
    idleSeconds,
  };
}

function resolveAppRoot(): string {
  const cwd = process.cwd();
  if (path.basename(cwd) === "next" && path.basename(path.dirname(cwd)) === "apps") {
    return cwd;
  }
  return path.join(cwd, "apps", "next");
}

function parseCommand(rawCommand: string | undefined): string[] {
  if (!rawCommand) {
    return DEFAULT_COMMAND;
  }

  return parseCommandJson(rawCommand, "HERMES_GATEWAY_COMMAND_JSON");
}

function parseOptionalCommand(rawCommand: string | undefined): string[] | undefined {
  if (!rawCommand) {
    return undefined;
  }

  return parseCommandJson(rawCommand, "HERMES_SUPERVISOR_COMMAND_JSON");
}

function parseCommandJson(rawCommand: string, envName: string): string[] {
  const parsed = JSON.parse(rawCommand);
  if (!Array.isArray(parsed) || parsed.some((part) => typeof part !== "string" || !part)) {
    throw new Error(`${envName} must be a JSON array of non-empty strings`);
  }

  return parsed;
}

function readPositiveInteger(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) {
    return fallback;
  }

  const value = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("HERMES_IDLE_SECONDS must be a positive integer");
  }
  return value;
}

function collectProviderEnv(
  env: NodeJS.ProcessEnv,
  provider: string | undefined,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const key of parseProviderEnvKeys(env.HERMES_PROVIDER_ENV_KEYS)) {
    const value = env[key];
    if (value?.trim()) {
      values[key] = value;
    } else if (env.HERMES_MODEL_API_KEY?.trim() && isApiKeyEnvName(key)) {
      values[key] = env.HERMES_MODEL_API_KEY.trim();
    }
  }
  return values;
}

function parseProviderEnvKeys(rawKeys: string | undefined): string[] {
  return (rawKeys ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);
}

function isApiKeyEnvName(key: string): boolean {
  return /(^|_)API_KEY$/.test(key) || /(^|_)TOKEN$/.test(key);
}

function applyProviderEnvAliases(
  provider: string | undefined,
  baseUrl: string | undefined,
  env: NodeJS.ProcessEnv,
  values: Record<string, string>,
): void {
  if (!provider) {
    return;
  }

  const alias = PROVIDER_ENV_ALIASES[provider.toLowerCase()];
  if (!alias) {
    return;
  }

  const modelApiKey = env.HERMES_MODEL_API_KEY?.trim();
  if (modelApiKey && !values[alias.apiKey]) {
    values[alias.apiKey] = modelApiKey;
  }

  if (baseUrl && alias.baseUrl && !values[alias.baseUrl]) {
    values[alias.baseUrl] = baseUrl;
  }
}

const PROVIDER_ENV_ALIASES: Record<string, { apiKey: string; baseUrl?: string }> = {
  deepseek: { apiKey: "DEEPSEEK_API_KEY", baseUrl: "DEEPSEEK_BASE_URL" },
  openrouter: { apiKey: "OPENROUTER_API_KEY", baseUrl: "OPENROUTER_BASE_URL" },
  openai: { apiKey: "OPENAI_API_KEY", baseUrl: "OPENAI_BASE_URL" },
};
