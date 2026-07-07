"use client";

import { useCallback, useEffect, useMemo } from "react";
import { CopilotKit } from "@copilotkit/react-core/v2";
import { ForkableCopilotChat } from "@/components/copilot-message-forks";
import type { ChatSessionSnapshot } from "@/lib/chat-session";
import {
  HERMES_ATTACHMENT_ACCEPT,
  HERMES_ATTACHMENT_MAX_SIZE,
} from "@/lib/hermes/attachment-config";
import { uploadHermesAttachment } from "@/lib/hermes/attachment-upload";
import { HERMES_SESSION_HEADER } from "@/lib/hermes/user";

type HermesSessionHostProps = {
  sessionId: string;
  initialSnapshot: ChatSessionSnapshot;
  visible: boolean;
  onNotice: (message: string) => void;
  onRunStateChange: (sessionId: string, isRunning: boolean) => void;
  onSnapshotChange: (sessionId: string, snapshot: ChatSessionSnapshot) => void;
};

export function HermesSessionHost({
  sessionId,
  initialSnapshot,
  visible,
  onNotice,
  onRunStateChange,
  onSnapshotChange,
}: HermesSessionHostProps) {
  useEffect(
    () => () => {
      onRunStateChange(sessionId, false);
    },
    [onRunStateChange, sessionId],
  );

  const copilotHeaders = useMemo(
    () => () => ({
      [HERMES_SESSION_HEADER]: sessionId,
    }),
    [sessionId],
  );

  const handleAttachmentUpload = useCallback(
    (file: File) => uploadHermesAttachment(file, { sessionId }),
    [sessionId],
  );

  const handleAttachmentUploadFailed = useCallback((error: { message: string }) => {
    onNotice(error.message || "Attachment upload failed.");
  }, [onNotice]);

  return (
    <div
      aria-hidden={!visible}
      className="session-host"
      data-session-visible={visible ? "true" : "false"}
      hidden={!visible}
    >
      <CopilotKit
        runtimeUrl="/api/copilotkit"
        agent="hermes"
        headers={copilotHeaders}
        properties={{ sessionId }}
        showDevConsole={false}
      >
        <ForkableCopilotChat
          agentId="hermes"
          initialSnapshot={initialSnapshot}
          sessionId={sessionId}
          onRunStateChange={onRunStateChange}
          onSnapshotChange={onSnapshotChange}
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
    </div>
  );
}
