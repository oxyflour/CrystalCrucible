import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export type HermesVisionConfig = {
  provider?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  env?: Record<string, string>;
};

const MANAGED_VISION_KEYS = ["provider", "model", "base_url", "api_key"] as const;

export function normalizeVisionConfig(config: HermesVisionConfig | undefined): HermesVisionConfig {
  if (!config) {
    return {};
  }

  const provider = emptyToUndefined(config.provider)?.toLowerCase();
  const model = emptyToUndefined(config.model);
  const baseUrl = emptyToUndefined(config.baseUrl);
  const apiKey = emptyToUndefined(config.apiKey);
  const alias = provider ? PROVIDER_ENV_ALIASES[provider] : undefined;
  const normalizedEnv = normalizeEnv(config.env);
  const env = alias
    ? { ...normalizedEnv, ...buildAliasedVisionEnv(alias, apiKey, baseUrl) }
    : { ...normalizedEnv, ...buildCustomVisionEnv(apiKey) };

  return {
    provider,
    model,
    baseUrl,
    apiKey: alias ? undefined : apiKey,
    env,
  };
}

export async function writeHermesVisionConfig(
  configPath: string,
  config: HermesVisionConfig,
): Promise<void> {
  const values = visionConfigToYamlValues(config);
  const existing = await readOptional(configPath);
  const next = upsertAuxiliaryVisionSection(existing, values);
  if (next === existing) {
    return;
  }

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, next, "utf8");
}

function buildAliasedVisionEnv(
  alias: { apiKey: string; baseUrl?: string },
  apiKey: string | undefined,
  baseUrl: string | undefined,
): Record<string, string> {
  const env: Record<string, string> = {};
  if (apiKey) {
    env[alias.apiKey] = apiKey;
  }
  if (baseUrl && alias.baseUrl) {
    env[alias.baseUrl] = baseUrl;
  }
  return env;
}

function buildCustomVisionEnv(apiKey: string | undefined): Record<string, string> {
  return apiKey ? { HERMES_VLM_API_KEY: apiKey } : {};
}

function normalizeEnv(env: Record<string, string> | undefined): Record<string, string> {
  if (!env) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(env).flatMap(([key, value]) => {
      const trimmedKey = key.trim();
      const trimmedValue = value?.trim();
      return trimmedKey && trimmedValue ? [[trimmedKey, trimmedValue]] : [];
    }),
  );
}

function visionConfigToYamlValues(config: HermesVisionConfig): Record<string, string> {
  const values: Record<string, string> = {};
  if (config.provider) {
    values.provider = config.provider;
  }
  if (config.model) {
    values.model = config.model;
  }
  if (config.baseUrl) {
    values.base_url = config.baseUrl;
  }
  if (config.apiKey) {
    values.api_key = config.apiKey;
  }
  return values;
}

function upsertAuxiliaryVisionSection(existing: string, values: Record<string, string>): string {
  const lines = existing ? existing.replace(/\r\n/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") {
    lines.pop();
  }

  const auxiliaryStart = lines.findIndex((line) => /^auxiliary\s*:/.test(line));
  if (auxiliaryStart === -1) {
    if (Object.keys(values).length === 0) {
      return existing;
    }
    const prefix = lines.length > 0 ? [...lines, ""] : [];
    return [
      ...prefix,
      "auxiliary:",
      "  vision:",
      ...renderVisionMapping(values),
    ].join("\n") + "\n";
  }

  let auxiliaryEnd = auxiliaryStart + 1;
  while (auxiliaryEnd < lines.length && !isTopLevelYamlKey(lines[auxiliaryEnd])) {
    auxiliaryEnd += 1;
  }

  const before = lines.slice(0, auxiliaryStart);
  const auxiliaryLines = lines.slice(auxiliaryStart + 1, auxiliaryEnd);
  const after = lines.slice(auxiliaryEnd);
  const nextAuxiliaryLines = upsertVisionSection(auxiliaryLines, values);
  const nextLines =
    nextAuxiliaryLines.length > 0
      ? [...before, "auxiliary:", ...nextAuxiliaryLines, ...after]
      : [...before, ...after];
  return `${nextLines.join("\n")}\n`;
}

function upsertVisionSection(lines: string[], values: Record<string, string>): string[] {
  const visionStart = lines.findIndex((line) => /^  vision\s*:/.test(line));
  if (visionStart === -1) {
    if (Object.keys(values).length === 0) {
      return lines;
    }
    return [...lines, "  vision:", ...renderVisionMapping(values)];
  }

  let visionEnd = visionStart + 1;
  while (visionEnd < lines.length && !isAuxiliaryChildKey(lines[visionEnd])) {
    visionEnd += 1;
  }

  const before = lines.slice(0, visionStart);
  const visionLines = lines.slice(visionStart + 1, visionEnd);
  const after = lines.slice(visionEnd);
  const nextVisionLines = upsertVisionMapping(visionLines, values);
  if (nextVisionLines.length === 0) {
    return [...before, ...after];
  }
  return [...before, "  vision:", ...nextVisionLines, ...after];
}

function upsertVisionMapping(lines: string[], values: Record<string, string>): string[] {
  const seen = new Set<string>();
  const next: string[] = [];

  for (const line of lines) {
    const match = /^(\s{4})([A-Za-z0-9_-]+)\s*:/.exec(line);
    if (!match) {
      next.push(line);
      continue;
    }
    const key = match[2];
    if (!MANAGED_VISION_KEYS.includes(key as (typeof MANAGED_VISION_KEYS)[number])) {
      next.push(line);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      seen.add(key);
      next.push(`    ${key}: ${yamlScalar(values[key])}`);
    }
  }

  for (const [key, value] of Object.entries(values)) {
    if (!seen.has(key)) {
      next.push(`    ${key}: ${yamlScalar(value)}`);
    }
  }

  return next;
}

function renderVisionMapping(values: Record<string, string>): string[] {
  return Object.entries(values).map(([key, value]) => `    ${key}: ${yamlScalar(value)}`);
}

function yamlScalar(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function isTopLevelYamlKey(line: string): boolean {
  return /^[A-Za-z0-9_-]+\s*:/.test(line);
}

function isAuxiliaryChildKey(line: string): boolean {
  return /^  [A-Za-z0-9_-]+\s*:/.test(line);
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

async function readOptional(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

const PROVIDER_ENV_ALIASES: Record<string, { apiKey: string; baseUrl?: string }> = {
  deepseek: { apiKey: "DEEPSEEK_API_KEY", baseUrl: "DEEPSEEK_BASE_URL" },
  openrouter: { apiKey: "OPENROUTER_API_KEY", baseUrl: "OPENROUTER_BASE_URL" },
  openai: { apiKey: "OPENAI_API_KEY" },
};
