"use client";

import { useEffect, useMemo, useRef } from "react";
import { HERMES_USER_HEADER } from "@/lib/hermes/user";
import type { FrontendToolDefinition, JsonSchema, PendingFrontendToolCall } from "./types";

export type HermesFrontendToolConfig<TArgs = unknown> = {
  userId: string;
  name: string;
  title?: string;
  description: string;
  inputSchema?: JsonSchema;
  parameters?: JsonSchema;
  enabled?: boolean;
  handler: (args: TArgs) => unknown | Promise<unknown>;
};

type HandlerRecord = {
  definition: FrontendToolDefinition;
  handler: (args: unknown) => unknown | Promise<unknown>;
};

class BrowserToolRegistry {
  private records = new Map<string, HandlerRecord>();
  private polling = false;
  private heartbeatTimer: number | undefined;

  constructor(private readonly userId: string) {}

  add(record: HandlerRecord): () => void {
    this.records.set(record.definition.name, record);
    void this.sync();
    this.start();
    return () => {
      this.records.delete(record.definition.name);
      void this.sync();
      if (this.records.size === 0) {
        this.stop();
      }
    };
  }

  private start(): void {
    if (!this.polling) {
      this.polling = true;
      void this.pollLoop();
      this.heartbeatTimer = window.setInterval(() => void this.heartbeat(), 15_000);
    }
  }

  private stop(): void {
    this.polling = false;
    if (this.heartbeatTimer !== undefined) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }

  private async sync(): Promise<void> {
    await fetch("/api/hermes/frontend-tools/register", {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        replace: true,
        tools: [...this.records.values()].map((record) => record.definition),
      }),
    }).catch(() => undefined);
  }

  private async heartbeat(): Promise<void> {
    await fetch("/api/hermes/frontend-tools/heartbeat", {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ toolNames: [...this.records.keys()] }),
    }).catch(() => undefined);
  }

  private async pollLoop(): Promise<void> {
    while (this.polling) {
      try {
        const response = await fetch("/api/hermes/frontend-tools/pending?waitMs=25000", {
          headers: { [HERMES_USER_HEADER]: this.userId },
        });
        const payload = (await response.json()) as { calls?: PendingFrontendToolCall[] };
        if (!this.polling) {
          return;
        }
        for (const call of payload.calls ?? []) {
          await this.handleCall(call);
        }
      } catch {
        await delay(1000);
      }
    }
  }

  private async handleCall(call: PendingFrontendToolCall): Promise<void> {
    const record = this.records.get(call.toolName);
    if (!record) {
      await this.submit(call.callId, { ok: false, error: `No browser handler for ${call.toolName}` });
      return;
    }

    try {
      const result = await record.handler(call.arguments);
      await this.submit(call.callId, { ok: true, result });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Frontend tool failed";
      await this.submit(call.callId, { ok: false, error: message });
    }
  }

  private async submit(callId: string, body: object): Promise<void> {
    await fetch("/api/hermes/frontend-tools/result", {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ callId, ...body }),
    }).catch(() => undefined);
  }

  private headers(): HeadersInit {
    return {
      "content-type": "application/json",
      [HERMES_USER_HEADER]: this.userId,
    };
  }
}

const registries = new Map<string, BrowserToolRegistry>();

export function useHermesFrontendTool<TArgs = unknown>(
  config: HermesFrontendToolConfig<TArgs>,
): void {
  const handlerRef = useRef(config.handler as (args: unknown) => unknown | Promise<unknown>);
  handlerRef.current = config.handler as (args: unknown) => unknown | Promise<unknown>;

  const definition = useMemo(
    () => ({
      name: config.name,
      title: config.title,
      description: config.description,
      inputSchema: config.inputSchema ?? config.parameters ?? { type: "object", properties: {} },
    }),
    [config.name, config.title, config.description, config.inputSchema, config.parameters],
  );

  useEffect(() => {
    if (config.enabled === false || !config.userId) {
      return;
    }
    const registry = getRegistry(config.userId);
    return registry.add({
      definition,
      handler: (args) => handlerRef.current(args),
    });
  }, [config.enabled, config.userId, definition]);
}

function getRegistry(userId: string): BrowserToolRegistry {
  let registry = registries.get(userId);
  if (!registry) {
    registry = new BrowserToolRegistry(userId);
    registries.set(userId, registry);
  }
  return registry;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
