import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  FRONTEND_MCP_SERVER_NAME,
  FRONTEND_MCP_SSE_PATH,
} from "@/lib/frontend-tools/types";

export type HermesFrontendToolsMcpConfig = {
  baseUrl: string;
  userId: string;
  token: string;
};

export type HermesTerminalConfig = {
  cwd: string;
};

const DEFAULT_API_SERVER_TOOLSETS = [
  "web",
  "browser",
  "terminal",
  "file",
  "code_execution",
  "vision",
  "image_gen",
  "skills",
  "todo",
  "memory",
  "session_search",
  "delegation",
  "cronjob",
];

export async function writeHermesFrontendToolsMcpConfig(
  configPath: string,
  config: HermesFrontendToolsMcpConfig,
): Promise<void> {
  const existing = await readOptional(configPath);
  const next = upsertTopLevelYamlSection(existing, "mcp_servers", renderMcpServers(config));

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, next, "utf8");
}

export async function writeHermesApiServerToolsetsConfig(
  configPath: string,
  extraToolsets: string[] = [],
): Promise<void> {
  const existing = await readOptional(configPath);
  const toolsets = [...new Set([...DEFAULT_API_SERVER_TOOLSETS, ...extraToolsets])];
  const next = upsertTopLevelYamlSection(
    existing,
    "platform_toolsets",
    ["  api_server:", ...toolsets.map((toolset) => `    - ${yamlScalar(toolset)}`)],
  );

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, next, "utf8");
}

export async function writeHermesTerminalConfig(
  configPath: string,
  config: HermesTerminalConfig,
): Promise<void> {
  const existing = await readOptional(configPath);
  const next = upsertTopLevelYamlMapping(existing, "terminal", {
    cwd: toHermesShellPath(config.cwd),
  });

  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, next, "utf8");
}

export async function readHermesFrontendToolsMcpToken(
  configPath: string,
  userId: string,
): Promise<string | undefined> {
  const existing = await readOptional(configPath);
  const existingUserId = findYamlEnvValue(existing, "HERMES_FRONTEND_TOOLS_USER_ID");
  const token =
    findYamlEnvValue(existing, "HERMES_FRONTEND_TOOLS_TOKEN") ??
    bearerToken(findYamlEnvValue(existing, "Authorization"));
  if (!token || (existingUserId && existingUserId !== userId)) {
    return undefined;
  }
  return token;
}

function renderMcpServers(config: HermesFrontendToolsMcpConfig): string[] {
  return [
    `  ${FRONTEND_MCP_SERVER_NAME}:`,
    `    url: ${yamlScalar(frontendToolsSseUrl(config.baseUrl, config.userId))}`,
    "    transport: 'sse'",
    "    headers:",
    `      Authorization: ${yamlScalar(`Bearer ${config.token}`)}`,
    "    timeout: 60",
    "    connect_timeout: 10",
  ];
}

function frontendToolsSseUrl(baseUrl: string, userId: string): string {
  const url = new URL(FRONTEND_MCP_SSE_PATH, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  url.searchParams.set("userId", userId);
  return url.toString();
}

function upsertTopLevelYamlSection(
  existing: string,
  sectionName: string,
  sectionLines: string[],
): string {
  const lines = existing ? existing.replace(/\r\n/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") {
    lines.pop();
  }

  const start = lines.findIndex((line) => line === `${sectionName}:`);
  if (start === -1) {
    const prefix = lines.length > 0 ? [...lines, ""] : [];
    return [...prefix, `${sectionName}:`, ...sectionLines].join("\n") + "\n";
  }

  let end = start + 1;
  while (end < lines.length && !/^[A-Za-z0-9_-]+\s*:/.test(lines[end])) {
    end += 1;
  }
  return [...lines.slice(0, start), `${sectionName}:`, ...sectionLines, ...lines.slice(end)].join(
    "\n",
  ) + "\n";
}

function upsertTopLevelYamlMapping(
  existing: string,
  sectionName: string,
  values: Record<string, string>,
): string {
  const lines = existing ? existing.replace(/\r\n/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") {
    lines.pop();
  }

  const start = lines.findIndex((line) => line === `${sectionName}:`);
  if (start === -1) {
    const prefix = lines.length > 0 ? [...lines, ""] : [];
    return [...prefix, `${sectionName}:`, ...renderYamlMapping(values)].join("\n") + "\n";
  }

  let end = start + 1;
  while (end < lines.length && !/^[A-Za-z0-9_-]+\s*:/.test(lines[end])) {
    end += 1;
  }
  return [
    ...lines.slice(0, start),
    `${sectionName}:`,
    ...upsertYamlMapping(lines.slice(start + 1, end), values),
    ...lines.slice(end),
  ].join("\n") + "\n";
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

function toHermesShellPath(value: string): string {
  return value.replaceAll("\\", "/");
}

function yamlScalar(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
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

function findYamlEnvValue(yaml: string, key: string): string | undefined {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = yaml.match(new RegExp(`^\\s+${escapedKey}:\\s*(.+?)\\s*$`, "m"));
  return match ? parseYamlScalar(match[1]) : undefined;
}

function parseYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'");
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function bearerToken(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  return value.toLowerCase().startsWith("bearer ") ? value.slice(7).trim() : value;
}
