"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HermesChatShell } from "@/components/hermes-chat-shell";
import { HermesSessionHost } from "@/components/hermes-session-host";
import { useHermesFrontendTool } from "@/lib/frontend-tools/use-hermes-frontend-tool";
import {
  addChatWorkspaceSession,
  isChatSessionSnapshotContentEqual,
  removeChatWorkspaceSession,
  replaceChatWorkspaceSessionSnapshot,
  selectChatWorkspaceSession,
} from "@/lib/chat-workspace-actions";
import type { ChatSessionSnapshot } from "@/lib/chat-session";
import { useHermesChatSession } from "@/lib/hermes/use-hermes-chat-session";
import { HERMES_SESSION_HEADER } from "@/lib/hermes/user";

const NOTICE_TOOL_SCHEMA = {
  type: "object",
  properties: {
    message: {
      type: "string",
      description: "Short message to display in the current browser UI.",
    },
  },
  required: ["message"],
};

export function HermesConsole() {
  const [activeUserId, setActiveUserId] = useState("");
  const [frontendNotice, setFrontendNotice] = useState("");
  const [runningSessionIds, setRunningSessionIds] = useState<string[]>([]);

  useEffect(() => {
    const userId = getOrCreateBrowserUserId();
    setActiveUserId(userId);
  }, []);

  const showNotice = useCallback((message: string) => {
    setFrontendNotice(message.trim().slice(0, 240) || "Chat session sync failed.");
  }, []);

  const { chatWorkspace, isChatWorkspaceLoaded, saveWorkspace } = useHermesChatSession(
    activeUserId,
    (error) => {
      showNotice(error.message);
    },
  );
  const activeSession = useMemo(
    () => chatWorkspace?.sessions.find((session) => session.id === chatWorkspace.activeSessionId) ?? null,
    [chatWorkspace],
  );

  useEffect(() => {
    if (!activeSession?.id) {
      return;
    }

    void fetch("/api/hermes/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [HERMES_SESSION_HEADER]: activeSession.id,
      },
      body: JSON.stringify({ sessionId: activeSession.id }),
    }).catch(() => undefined);
  }, [activeSession?.id]);

  const handleRunStateChange = useCallback((sessionId: string, isRunning: boolean) => {
    setRunningSessionIds((current) => {
      const next = new Set(current);
      if (isRunning) {
        next.add(sessionId);
      } else {
        next.delete(sessionId);
      }
      const sorted = [...next].sort();
      return sorted.length === current.length && sorted.every((value, index) => value === current[index])
        ? current
        : sorted;
    });
  }, []);

  const handleCreateSession = useCallback(() => {
    if (!chatWorkspace || !isChatWorkspaceLoaded) {
      return;
    }
    saveWorkspace((current) => addChatWorkspaceSession(current));
  }, [chatWorkspace, isChatWorkspaceLoaded, saveWorkspace]);

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (!chatWorkspace || !isChatWorkspaceLoaded) {
        return;
      }
      saveWorkspace((current) => selectChatWorkspaceSession(current, sessionId));
    },
    [chatWorkspace, isChatWorkspaceLoaded, saveWorkspace],
  );

  const handleRemoveSession = useCallback(
    (sessionId: string) => {
      if (!chatWorkspace || runningSessionIds.includes(sessionId)) {
        return;
      }
      saveWorkspace((current) => removeChatWorkspaceSession(current, sessionId));
    },
    [chatWorkspace, runningSessionIds, saveWorkspace],
  );

  const handleSnapshotChange = useCallback(
    (sessionId: string, snapshot: ChatSessionSnapshot) => {
      saveWorkspace((current) => {
        const previousSnapshot = current.sessions.find((session) => session.id === sessionId)?.snapshot;
        if (!previousSnapshot || isChatSessionSnapshotContentEqual(previousSnapshot, snapshot)) {
          return current;
        }
        return replaceChatWorkspaceSessionSnapshot(current, sessionId, snapshot);
      });
    },
    [saveWorkspace],
  );

  useHermesFrontendTool<{ message?: unknown }>({
    userId: activeUserId,
    enabled: Boolean(activeUserId),
    name: "show_frontend_notice",
    description: "Show a short notice in the current CrystalCrucible browser UI.",
    inputSchema: NOTICE_TOOL_SCHEMA,
    handler: ({ message }) => {
      const text = typeof message === "string" && message.trim()
        ? message.trim().slice(0, 240)
        : "Hermes called the browser tool.";
      setFrontendNotice(text);
      return { displayed: true, message: text };
    },
  });

  return (
    <main className="shell">
      {frontendNotice ? (
        <div className="frontend-notice" role="status">
          {frontendNotice}
        </div>
      ) : null}
      <section className="chat-panel" aria-label="Hermes chat">
        {activeUserId && isChatWorkspaceLoaded && chatWorkspace && activeSession ? (
          <HermesChatShell
            activeSessionId={chatWorkspace.activeSessionId}
            onCreateSession={handleCreateSession}
            onRemoveSession={handleRemoveSession}
            onSelectSession={handleSelectSession}
            runningSessionIds={runningSessionIds}
            sessions={chatWorkspace.sessions}
          >
            {chatWorkspace.sessions.map((session) => (
              <HermesSessionHost
                key={session.id}
                initialSnapshot={session.snapshot}
                onNotice={showNotice}
                onRunStateChange={handleRunStateChange}
                onSnapshotChange={handleSnapshotChange}
                sessionId={session.id}
                visible={session.id === chatWorkspace.activeSessionId}
              />
            ))}
          </HermesChatShell>
        ) : (
          <div className="empty-chat">Starting session</div>
        )}
      </section>
    </main>
  );
}

function getOrCreateBrowserUserId(): string {
  const stored = readStoredUserId();
  const userId = stored || `user-${createBrowserIdSuffix()}`;
  try {
    window.localStorage.setItem("hermes-user-id", userId);
  } catch {
    // The in-app browser can deny storage access; the in-memory id is enough.
  }
  return userId;
}

function readStoredUserId(): string {
  try {
    return window.localStorage.getItem("hermes-user-id") ?? "";
  } catch {
    return "";
  }
}

function createBrowserIdSuffix(): string {
  const randomUUID = window.crypto?.randomUUID;
  if (typeof randomUUID === "function") {
    return randomUUID.call(window.crypto).slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}
