"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CopilotKit } from "@copilotkit/react-core/v2";
import { ForkableCopilotChat } from "@/components/copilot-message-forks";
import { HermesChatShell } from "@/components/hermes-chat-shell";
import { useHermesFrontendTool } from "@/lib/frontend-tools/use-hermes-frontend-tool";
import { getActiveChatWorkspaceSession } from "@/lib/chat-workspace";
import {
  addChatWorkspaceSession,
  isChatSessionSnapshotContentEqual,
  removeChatWorkspaceSession,
  replaceChatWorkspaceSessionSnapshot,
  selectChatWorkspaceSession,
} from "@/lib/chat-workspace-actions";
import type { ChatSessionSnapshot } from "@/lib/chat-session";
import {
  HERMES_ATTACHMENT_ACCEPT,
  HERMES_ATTACHMENT_MAX_SIZE,
} from "@/lib/hermes/attachment-config";
import { uploadHermesAttachment } from "@/lib/hermes/attachment-upload";
import { useHermesChatSession } from "@/lib/hermes/use-hermes-chat-session";
import { HERMES_USER_HEADER } from "@/lib/hermes/user";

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
  const [isChatRunning, setIsChatRunning] = useState(false);

  useEffect(() => {
    const userId = getOrCreateBrowserUserId();
    setActiveUserId(userId);
  }, []);

  useEffect(() => {
    if (!activeUserId) {
      return;
    }

    void fetch("/api/hermes/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [HERMES_USER_HEADER]: activeUserId,
      },
      body: JSON.stringify({ userId: activeUserId }),
    }).catch(() => undefined);
  }, [activeUserId]);

  const showNotice = useCallback((message: string) => {
    setFrontendNotice(message.trim().slice(0, 240) || "Chat session sync failed.");
  }, []);

  const { chatWorkspace, isChatWorkspaceLoaded, saveWorkspace } = useHermesChatSession(
    activeUserId,
    (error) => {
      showNotice(error.message);
    },
  );
  const activeSession = chatWorkspace ? getActiveChatWorkspaceSession(chatWorkspace) : null;

  const copilotHeaders = useMemo(
    () => () => ({
      [HERMES_USER_HEADER]: activeUserId,
    }),
    [activeUserId],
  );

  const handleAttachmentUpload = useCallback(
    (file: File) => uploadHermesAttachment(file, { userId: activeUserId }),
    [activeUserId],
  );

  const handleAttachmentUploadFailed = useCallback((error: { message: string }) => {
    showNotice(error.message || "Attachment upload failed.");
  }, [showNotice]);

  const handleRunStateChange = useCallback((isRunning: boolean) => {
    setIsChatRunning((current) => current === isRunning ? current : isRunning);
  }, []);

  const handleCreateSession = useCallback(() => {
    if (!chatWorkspace || isChatRunning) {
      return;
    }
    saveWorkspace(addChatWorkspaceSession(chatWorkspace));
  }, [chatWorkspace, isChatRunning, saveWorkspace]);

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      if (!chatWorkspace || isChatRunning) {
        return;
      }
      saveWorkspace(selectChatWorkspaceSession(chatWorkspace, sessionId));
    },
    [chatWorkspace, isChatRunning, saveWorkspace],
  );

  const handleRemoveSession = useCallback(
    (sessionId: string) => {
      if (!chatWorkspace || isChatRunning) {
        return;
      }
      saveWorkspace(removeChatWorkspaceSession(chatWorkspace, sessionId));
    },
    [chatWorkspace, isChatRunning, saveWorkspace],
  );

  const handleSnapshotChange = useCallback(
    (snapshot: ChatSessionSnapshot) => {
      if (!chatWorkspace || !activeSession) {
        return;
      }
      if (isChatSessionSnapshotContentEqual(activeSession.snapshot, snapshot)) {
        return;
      }
      saveWorkspace(replaceChatWorkspaceSessionSnapshot(chatWorkspace, activeSession.id, snapshot));
    },
    [activeSession, chatWorkspace, saveWorkspace],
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
            disabled={isChatRunning}
            onCreateSession={handleCreateSession}
            onRemoveSession={handleRemoveSession}
            onSelectSession={handleSelectSession}
            sessions={chatWorkspace.sessions}
          >
            <CopilotKit
              runtimeUrl="/api/copilotkit"
              agent="hermes"
              headers={copilotHeaders}
              properties={{ userId: activeUserId }}
              showDevConsole={false}
            >
              <ForkableCopilotChat
                key={`${activeUserId}:${activeSession.id}`}
                agentId="hermes"
                initialSnapshot={activeSession.snapshot}
                onRunStateChange={handleRunStateChange}
                onSnapshotChange={handleSnapshotChange}
                attachments={{
                  enabled: true,
                  accept: HERMES_ATTACHMENT_ACCEPT,
                  maxSize: HERMES_ATTACHMENT_MAX_SIZE,
                  onUpload: handleAttachmentUpload,
                  onUploadFailed: handleAttachmentUploadFailed,
                }}
                labels={{
                  modalHeaderTitle: "Hermes",
                  welcomeMessageText: "Hi There!",
                  chatInputPlaceholder: "Talk to Hermes",
                }}
              />
            </CopilotKit>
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
