import type { HermesModelConfig } from "./model-config";
import type { HermesFrontendToolsMcpConfig } from "./mcp-config";
import type { HermesSessionLogPaths } from "./session-logs";
import type { HermesChildProcess, SpawnLike } from "./supervisor-launcher";
import type { HermesVisionConfig } from "./vision-config";

export type ManagedHermesSession = {
  userId: string;
  slug: string;
  homeDir: string;
  host: string;
  port: number;
  apiKey: string;
  modelName: string;
  baseUrl: string;
  child: HermesChildProcess;
  logPaths: HermesSessionLogPaths;
  lastSeen: number;
};

export type HermesProcessManagerOptions = {
  dataDir: string;
  hermesAppDir: string;
  workspaceDir?: string;
  supervisorPath: string;
  host?: string;
  idleSeconds?: number;
  pythonExecutable?: string;
  pythonCommand?: string[];
  command?: string[];
  allocatePort?: () => Promise<number>;
  spawn?: SpawnLike;
  fetch?: typeof fetch;
  startupTimeoutMs?: number;
  healthPollMs?: number;
  modelConfig?: HermesModelConfig;
  visionConfig?: HermesVisionConfig;
  frontendTools?: Omit<HermesFrontendToolsMcpConfig, "userId" | "token">;
};
