import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { type HermesModelConfig, writeHermesModelConfig } from "./model-config";
import {
  writeHermesApiServerToolsetsConfig,
  readHermesFrontendToolsMcpToken,
  type HermesFrontendToolsMcpConfig,
  writeHermesFrontendToolsMcpConfig,
  writeHermesTerminalConfig,
} from "./mcp-config";
import { writeHermesEnvFile } from "./process-env";
import { getSessionLogPaths, type HermesSessionLogPaths } from "./session-logs";
import { normalizeVisionConfig, writeHermesVisionConfig, type HermesVisionConfig } from "./vision-config";

export type HermesSessionProvision = {
  homeDir: string;
  logPaths: HermesSessionLogPaths;
  port: number;
  apiKey: string;
  modelName: string;
  baseUrl: string;
  envValues: Record<string, string>;
  frontendTools?: HermesFrontendToolsMcpConfig;
};

export async function provisionHermesSession({
  dataDir,
  slug,
  host,
  allocatePort,
  modelConfig,
  visionConfig,
  userId = slug,
  frontendTools,
  workspaceDir = process.cwd(),
  gatewayAllowAllUsers = process.env.HERMES_GATEWAY_ALLOW_ALL_USERS ?? "true",
}: {
  dataDir: string;
  slug: string;
  host: string;
  allocatePort: () => Promise<number>;
  modelConfig: HermesModelConfig;
  visionConfig?: HermesVisionConfig;
  userId?: string;
  frontendTools?: Omit<HermesFrontendToolsMcpConfig, "userId" | "token">;
  workspaceDir?: string;
  gatewayAllowAllUsers?: string;
}): Promise<HermesSessionProvision> {
  const homeDir = path.join(dataDir, slug);
  const logPaths = getSessionLogPaths(homeDir);
  await mkdir(path.dirname(logPaths.stdout), { recursive: true });
  const port = await allocatePort();
  const apiKey = randomBytes(32).toString("hex");
  const modelName = slug;
  const configPath = path.join(homeDir, "config.yaml");
  const existingFrontendToolsToken = frontendTools
    ? await readHermesFrontendToolsMcpToken(configPath, userId)
    : undefined;
  const frontendToolsConfig = frontendTools
    ? {
        ...frontendTools,
        userId,
        token: existingFrontendToolsToken ?? randomBytes(32).toString("hex"),
      }
    : undefined;
  const gitBashPath = defaultGitBashPath(process.env.HERMES_GIT_BASH_PATH);
  const normalizedVisionConfig = normalizeVisionConfig(visionConfig);
  const envValues = {
    API_SERVER_ENABLED: "true",
    API_SERVER_HOST: host,
    API_SERVER_PORT: String(port),
    API_SERVER_KEY: apiKey,
    API_SERVER_MODEL_NAME: modelName,
    GATEWAY_ALLOW_ALL_USERS: gatewayAllowAllUsers,
    ...(gitBashPath ? { HERMES_GIT_BASH_PATH: gitBashPath } : {}),
    ...modelConfig.env,
    ...normalizedVisionConfig.env,
  };

  await writeHermesEnvFile(path.join(homeDir, ".env"), envValues);
  await writeHermesModelConfig(configPath, modelConfig);
  await writeHermesVisionConfig(configPath, normalizedVisionConfig);
  await writeHermesTerminalConfig(configPath, { cwd: workspaceDir });
  await writeHermesApiServerToolsetsConfig(
    configPath,
    frontendToolsConfig ? ["copilotkit_frontend"] : [],
  );
  if (frontendToolsConfig) {
    await writeHermesFrontendToolsMcpConfig(configPath, frontendToolsConfig);
  }

  return {
    homeDir,
    logPaths,
    port,
    apiKey,
    modelName,
    baseUrl: `http://${host}:${port}/v1`,
    envValues,
    frontendTools: frontendToolsConfig,
  };
}

function defaultGitBashPath(existing: string | undefined): string | undefined {
  if (existing?.trim()) {
    return existing;
  }
  return process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : undefined;
}
