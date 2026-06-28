import { randomUUID } from "node:crypto";
import {
  assertFrontendToolDefinition,
  fromMcpFrontendToolName,
  toMcpFrontendToolName,
  type FrontendToolDefinition,
  type FrontendToolResult,
  type PendingFrontendToolCall,
} from "./types";

const ACTIVE_TOOL_TTL_MS = 45_000;

type ToolRecord = {
  definition: FrontendToolDefinition;
  lastSeen: number;
};

type PendingCall = PendingFrontendToolCall & {
  deliveredAt: number | null;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};

type UserState = {
  tools: Map<string, ToolRecord>;
  pending: Map<string, PendingCall>;
  waiters: Set<() => void>;
  toolListListeners: Set<(snapshot: { version: number }) => void>;
  mcpToken?: string;
  version: number;
};

export class FrontendToolBroker {
  private users = new Map<string, UserState>();

  registerTools(userId: string, tools: FrontendToolDefinition[]) {
    const state = this.getState(userId);
    const now = Date.now();
    let changed = false;

    for (const tool of tools) {
      assertFrontendToolDefinition(tool);
      const existing = state.tools.get(tool.name);
      const next = normalizeToolDefinition(tool);
      if (!existing || JSON.stringify(existing.definition) !== JSON.stringify(next)) {
        changed = true;
      }
      state.tools.set(tool.name, { definition: next, lastSeen: now });
    }

    if (changed) {
      this.bumpVersion(state);
    }
    return this.listTools(userId);
  }

  replaceTools(userId: string, tools: FrontendToolDefinition[]) {
    for (const tool of tools) {
      assertFrontendToolDefinition(tool);
    }
    const state = this.getState(userId);
    const nextNames = new Set(tools.map((tool) => tool.name));
    let changed = false;
    for (const name of state.tools.keys()) {
      if (!nextNames.has(name)) {
        state.tools.delete(name);
        changed = true;
      }
    }

    this.registerTools(userId, tools);
    if (changed) {
      this.bumpVersion(state);
    }
    return this.listTools(userId);
  }

  heartbeat(userId: string, toolNames: string[]) {
    const state = this.getState(userId);
    const now = Date.now();
    for (const name of toolNames.map(fromMcpFrontendToolName)) {
      const tool = state.tools.get(name);
      if (tool) {
        tool.lastSeen = now;
      }
    }
    return this.listTools(userId);
  }

  listTools(userId: string) {
    const state = this.getState(userId);
    this.cleanupStaleTools(state);
    return {
      version: state.version,
      tools: [...state.tools.values()].map((record) => record.definition),
    };
  }

  subscribeToolListChanged(
    userId: string,
    listener: (snapshot: { version: number }) => void,
  ): () => void {
    const state = this.getState(userId);
    state.toolListListeners.add(listener);
    return () => state.toolListListeners.delete(listener);
  }

  callTool(userId: string, name: string, args: unknown, timeoutMs = 30_000): Promise<unknown> {
    const state = this.getState(userId);
    const toolName = fromMcpFrontendToolName(name);
    this.cleanupStaleTools(state);

    if (!state.tools.has(toolName)) {
      return Promise.reject(new Error(`Frontend tool is not registered: ${toolName}`));
    }

    return new Promise((resolve, reject) => {
      const callId = randomUUID();
      const timeout = setTimeout(() => {
        state.pending.delete(callId);
        reject(new Error(`Frontend tool timed out: ${toolName}`));
      }, timeoutMs);

      state.pending.set(callId, {
        callId,
        toolName,
        mcpToolName: toMcpFrontendToolName(toolName),
        arguments: args ?? {},
        createdAt: new Date().toISOString(),
        deliveredAt: null,
        resolve,
        reject,
        timeout,
      });
      this.notifyWaiters(state);
    });
  }

  async takePendingCalls(userId: string, waitMs = 25_000): Promise<PendingFrontendToolCall[]> {
    const state = this.getState(userId);
    const immediate = this.collectPendingCalls(state);
    if (immediate.length > 0 || waitMs <= 0) {
      return immediate;
    }

    await new Promise<void>((resolve) => {
      let waiter = () => undefined;
      const timer = setTimeout(() => {
        state.waiters.delete(waiter);
        resolve();
      }, waitMs);
      waiter = () => {
        clearTimeout(timer);
        state.waiters.delete(waiter);
        resolve();
      };
      state.waiters.add(waiter);
    });
    return this.collectPendingCalls(state);
  }

  submitResult(userId: string, callId: string, result: FrontendToolResult): boolean {
    const state = this.getState(userId);
    const call = state.pending.get(callId);
    if (!call) {
      return false;
    }

    clearTimeout(call.timeout);
    state.pending.delete(callId);
    if (result.ok) {
      call.resolve(result.result);
    } else {
      call.reject(new Error(result.error));
    }
    return true;
  }

  setMcpToken(userId: string, token: string): void {
    this.getState(userId).mcpToken = token;
  }

  verifyMcpToken(userId: string, token: string): boolean {
    return Boolean(token && this.getState(userId).mcpToken === token);
  }

  resetForTests(): void {
    for (const state of this.users.values()) {
      for (const call of state.pending.values()) {
        clearTimeout(call.timeout);
      }
    }
    this.users.clear();
  }

  private getState(userId: string): UserState {
    const key = userId.trim() || "anonymous";
    let state = this.users.get(key);
    if (!state) {
      state = {
        tools: new Map(),
        pending: new Map(),
        waiters: new Set(),
        toolListListeners: new Set(),
        version: 0,
      };
      this.users.set(key, state);
    }
    return state;
  }

  private bumpVersion(state: UserState): void {
    state.version += 1;
    for (const listener of [...state.toolListListeners]) {
      listener({ version: state.version });
    }
  }

  private cleanupStaleTools(state: UserState): void {
    const cutoff = Date.now() - ACTIVE_TOOL_TTL_MS;
    let changed = false;
    for (const [name, record] of state.tools) {
      if (record.lastSeen < cutoff) {
        state.tools.delete(name);
        changed = true;
      }
    }
    if (changed) {
      this.bumpVersion(state);
    }
  }

  private collectPendingCalls(state: UserState): PendingFrontendToolCall[] {
    const calls = [...state.pending.values()].filter((call) => call.deliveredAt === null);
    const now = Date.now();
    for (const call of calls) {
      call.deliveredAt = now;
    }
    return calls.map(({ resolve, reject, timeout, deliveredAt, ...call }) => call);
  }

  private notifyWaiters(state: UserState): void {
    for (const waiter of [...state.waiters]) {
      state.waiters.delete(waiter);
      waiter();
    }
  }
}

function normalizeToolDefinition(tool: FrontendToolDefinition): FrontendToolDefinition {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
  };
}

type FrontendToolBrokerGlobal = typeof globalThis & {
  __crystalFrontendToolBroker?: FrontendToolBroker;
};

const brokerGlobal = globalThis as FrontendToolBrokerGlobal;
export const frontendToolBroker =
  brokerGlobal.__crystalFrontendToolBroker ?? new FrontendToolBroker();
brokerGlobal.__crystalFrontendToolBroker = frontendToolBroker;

export function resetFrontendToolBrokerForTests(): void {
  frontendToolBroker.resetForTests();
}
