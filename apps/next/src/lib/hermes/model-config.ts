import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export type HermesModelConfig = {
  defaultModel?: string;
  provider?: string;
  baseUrl?: string;
  env?: Record<string, string>;
};

export function normalizeModelConfig(config: HermesModelConfig | undefined): HermesModelConfig {
  if (!config) {
    return {};
  }

  const env = Object.fromEntries(
    Object.entries(config.env ?? {}).filter(([, value]) => typeof value === "string" && value),
  );
  return {
    defaultModel: emptyToUndefined(config.defaultModel),
    provider: emptyToUndefined(config.provider),
    baseUrl: emptyToUndefined(config.baseUrl),
    env,
  };
}

export async function writeHermesModelConfig(
  configPath: string,
  config: HermesModelConfig,
): Promise<void> {
  const modelValues = modelConfigToYamlValues(config);
  if (Object.keys(modelValues).length === 0) {
    return;
  }

  const existing = await readOptional(configPath);
  const next = upsertTopLevelYamlSection(existing, "model", modelValues);

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, next, "utf8");
}

function modelConfigToYamlValues(config: HermesModelConfig): Record<string, string> {
  const values: Record<string, string> = {};
  if (config.defaultModel) {
    values.default = config.defaultModel;
  }
  if (config.provider) {
    values.provider = config.provider;
  }
  if (config.baseUrl) {
    values.base_url = config.baseUrl;
  }
  return values;
}

function upsertTopLevelYamlSection(
  existing: string,
  sectionName: string,
  values: Record<string, string>,
): string {
  const lines = existing ? existing.replace(/\r\n/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") {
    lines.pop();
  }

  const sectionStart = lines.findIndex((line) =>
    new RegExp(`^${escapeRegExp(sectionName)}\\s*:`).test(line),
  );

  if (sectionStart === -1) {
    const prefix = lines.length > 0 ? [...lines, ""] : [];
    return [...prefix, sectionName + ":", ...renderYamlMapping(values)].join("\n") + "\n";
  }

  let sectionEnd = sectionStart + 1;
  while (sectionEnd < lines.length && !isTopLevelYamlKey(lines[sectionEnd])) {
    sectionEnd += 1;
  }

  const before = lines.slice(0, sectionStart);
  const sectionLines = lines.slice(sectionStart + 1, sectionEnd);
  const after = lines.slice(sectionEnd);
  const nextSection = [sectionName + ":", ...upsertYamlMapping(sectionLines, values)];
  return [...before, ...nextSection, ...after].join("\n") + "\n";
}

function upsertYamlMapping(lines: string[], values: Record<string, string>): string[] {
  const seen = new Set<string>();
  const next = lines.map((line) => {
    const match = /^(\s{2})([A-Za-z0-9_-]+)\s*:/.exec(line);
    if (!match) {
      return line;
    }
    const key = match[2];
    if (!Object.prototype.hasOwnProperty.call(values, key)) {
      return line;
    }
    seen.add(key);
    return `  ${key}: ${yamlScalar(values[key])}`;
  });

  for (const [key, value] of Object.entries(values)) {
    if (!seen.has(key)) {
      next.push(`  ${key}: ${yamlScalar(value)}`);
    }
  }
  return next;
}

function renderYamlMapping(values: Record<string, string>): string[] {
  return Object.entries(values).map(([key, value]) => `  ${key}: ${yamlScalar(value)}`);
}

function yamlScalar(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function isTopLevelYamlKey(line: string): boolean {
  return /^[A-Za-z0-9_-]+\s*:/.test(line);
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
