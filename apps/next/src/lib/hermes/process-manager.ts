import { spawn as nodeSpawn } from "node:child_process";
import path from "node:path";
import {
  DEFAULT_GATEWAY_COMMAND,
  DEFAULT_IDLE_SECONDS,
  defaultPythonCommand,
} from "./defaults";
import { waitForChildFailure, waitForHermesHealthy } from "./gateway-health";
import { frontendToolBroker } from "@/lib/frontend-tools/broker";
import { normalizeModelConfig, type HermesModelConfig } from "./model-config";
import type { HermesFrontendToolsMcpConfig } from "./mcp-config";
import { allocatePort } from "./ports";
import { isChildAlive } from "./process-state";
import { slugifyUserId } from "./session-id";
import { provisionHermesSession } from "./session-provisioner";
import {
  attachProcessLogs,
  getSessionLogPaths,
  type HermesSessionLogPaths,
} from "./session-logs";
import {
  launchHermesSupervisor,
  type HermesChildProcess,
  type SpawnLike,
} from "./supervisor-launcher";
import type {
  HermesProcessManagerOptions,
  ManagedHermesSession,
} from "./process-manager-types";
import { normalizeVisionConfig, type HermesVisionConfig } from "./vision-config";

export type { HermesProcessManagerOptions, ManagedHermesSession } from "./process-manager-types";
export type { HermesModelConfig } from "./model-config";
export { writeHermesModelConfig } from "./model-config";
export { allocatePort } from "./ports";
export { writeHermesEnvFile } from "./process-env";
export type { HermesSessionLogPaths } from "./session-logs";
export { getSessionLogPaths } from "./session-logs";
export { slugifyUserId } from "./session-id";
export type { HermesChildProcess, SpawnLike } from "./supervisor-launcher";

export class HermesProcessManager {
  private sessions = new Map<string, ManagedHermesSession>();
  private pendingStarts = new Map<string, Promise<ManagedHermesSession>>();
  private readonly dataDir: string;
  private readonly hermesAppDir: string;
  private readonly workspaceDir: string;
  private readonly supervisorPath: string;
  private readonly host: string;
  private readonly idleSeconds: number;
  private readonly pythonCommand: string[];
  private readonly command: string[];
  private readonly allocatePortFn: () => Promise<number>;
  private readonly spawnFn: SpawnLike;
  private readonly fetchFn: typeof fetch;
  private readonly startupTimeoutMs: number;
  private readonly healthPollMs: number;
  private readonly modelConfig: HermesModelConfig;
  private readonly visionConfig: HermesVisionConfig;
  private readonly frontendTools?: Omit<HermesFrontendToolsMcpConfig, "userId" | "token">;

  constructor(options: HermesProcessManagerOptions) {
    this.dataDir = options.dataDir;
    this.hermesAppDir = options.hermesAppDir;
    this.workspaceDir = options.workspaceDir ?? path.resolve(options.hermesAppDir, "../..");
    this.supervisorPath = options.supervisorPath;
    this.host = options.host ?? "127.0.0.1";
    this.idleSeconds = options.idleSeconds ?? DEFAULT_IDLE_SECONDS;
    this.pythonCommand =
      options.pythonCommand ??
      (options.pythonExecutable ? [options.pythonExecutable] : defaultPythonCommand());
    this.command = options.command ?? DEFAULT_GATEWAY_COMMAND;
    this.allocatePortFn = options.allocatePort ?? allocatePort;
    this.spawnFn = options.spawn ?? nodeSpawn;
    this.fetchFn = options.fetch ?? fetch;
    this.startupTimeoutMs = options.startupTimeoutMs ?? 30_000;
    this.healthPollMs = options.healthPollMs ?? 500;
    this.modelConfig = normalizeModelConfig(options.modelConfig);
    this.visionConfig = normalizeVisionConfig(options.visionConfig);
    this.frontendTools = options.frontendTools;
  }

  async getOrCreate(userId: string): Promise<ManagedHermesSession> {
    const slug = slugifyUserId(userId);
    const existing = this.sessions.get(slug);
    if (existing && isChildAlive(existing.child)) {
      this.feed(existing);
      existing.lastSeen = Date.now();
      return existing;
    }

    const pending = this.pendingStarts.get(slug);
    if (pending) {
      const session = await pending;
      this.feed(session);
      return session;
    }

    const start = this.startSession(userId, slug);
    this.pendingStarts.set(slug, start);
    try {
      return await start;
    } finally {
      if (this.pendingStarts.get(slug) === start) {
        this.pendingStarts.delete(slug);
      }
    }
  }

  private async startSession(userId: string, slug: string): Promise<ManagedHermesSession> {
    const provision = await provisionHermesSession({
      dataDir: this.dataDir,
      slug,
      host: this.host,
      allocatePort: this.allocatePortFn,
      modelConfig: this.modelConfig,
      visionConfig: this.visionConfig,
      userId,
      frontendTools: this.frontendTools,
      workspaceDir: this.workspaceDir,
    });
    if (provision.frontendTools) {
      frontendToolBroker.setMcpToken(userId, provision.frontendTools.token);
    }

    const launch = launchHermesSupervisor({
      hermesAppDir: this.hermesAppDir,
      supervisorPath: this.supervisorPath,
      host: this.host,
      idleSeconds: this.idleSeconds,
      pythonCommand: this.pythonCommand,
      command: this.command,
      spawn: this.spawnFn,
      session: {
        homeDir: provision.homeDir,
        port: provision.port,
        apiKey: provision.apiKey,
        modelName: provision.modelName,
        modelEnv: {
          ...this.modelConfig.env,
          ...this.visionConfig.env,
        },
        provider: this.modelConfig.provider,
      },
    });
    const child = launch.child;
    attachProcessLogs(child, provision.logPaths, {
      executable: launch.executable,
      args: launch.args,
      apiKey: provision.apiKey,
    });

    const session: ManagedHermesSession = {
      userId,
      slug,
      homeDir: provision.homeDir,
      host: this.host,
      port: provision.port,
      apiKey: provision.apiKey,
      modelName: provision.modelName,
      baseUrl: provision.baseUrl,
      child,
      logPaths: provision.logPaths,
      lastSeen: Date.now(),
    };

    child.once?.("exit", () => {
      if (this.sessions.get(slug)?.child === child) {
        this.sessions.delete(slug);
      }
    });

    try {
      await Promise.race([
        waitForHermesHealthy(session, {
          fetch: this.fetchFn,
          startupTimeoutMs: this.startupTimeoutMs,
          healthPollMs: this.healthPollMs,
        }),
        waitForChildFailure(child),
      ]);
      this.sessions.set(slug, session);
      return session;
    } catch (error) {
      child.kill?.();
      child.stdin?.end?.();
      throw error;
    }
  }

  get(slugOrUserId: string): ManagedHermesSession | undefined {
    return this.sessions.get(slugifyUserId(slugOrUserId));
  }

  list(): ManagedHermesSession[] {
    return [...this.sessions.values()];
  }

  getLogPaths(slugOrUserId: string): HermesSessionLogPaths {
    return getSessionLogPaths(path.join(this.dataDir, slugifyUserId(slugOrUserId)));
  }

  getIdleSeconds(): number {
    return this.idleSeconds;
  }

  feed(session: ManagedHermesSession): void {
    if (session.child.stdin?.writable) {
      session.child.stdin.write("ping\n");
    }
    session.lastSeen = Date.now();
  }

}
