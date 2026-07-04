"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CopilotKit } from "@copilotkit/react-core/v2";
import { ForkableCopilotChat } from "@/components/copilot-message-forks";
import { useHermesFrontendTool } from "@/lib/frontend-tools/use-hermes-frontend-tool";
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

  const { chatSnapshot, isChatSnapshotLoaded, saveSnapshot } = useHermesChatSession(
    activeUserId,
    (error) => {
      showNotice(error.message);
    },
  );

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
        {activeUserId && isChatSnapshotLoaded && chatSnapshot ? (
          <CopilotKit
            runtimeUrl="/api/copilotkit"
            agent="hermes"
            headers={copilotHeaders}
            properties={{ userId: activeUserId }}
            showDevConsole={false}
          >
            <ForkableCopilotChat
              key={activeUserId}
              agentId="hermes"
              initialSnapshot={chatSnapshot}
              onSnapshotChange={saveSnapshot}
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
