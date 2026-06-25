"use client";

import { useEffect, useMemo, useState } from "react";
import { CopilotChat, CopilotKit } from "@copilotkit/react-core/v2";
import { HERMES_USER_HEADER } from "@/lib/hermes/user";

export function HermesConsole() {
  const [activeUserId, setActiveUserId] = useState("");

  useEffect(() => {
    const stored = window.localStorage.getItem("hermes-user-id");
    const userId = stored || `user-${crypto.randomUUID().slice(0, 8)}`;
    window.localStorage.setItem("hermes-user-id", userId);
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

  const copilotHeaders = useMemo(
    () => () => ({
      [HERMES_USER_HEADER]: activeUserId,
    }),
    [activeUserId],
  );

  return (
    <main className="shell">
      <section className="chat-panel" aria-label="Hermes chat">
        {activeUserId ? (
          <CopilotKit
            runtimeUrl="/api/copilotkit"
            agent="hermes"
            headers={copilotHeaders}
            properties={{ userId: activeUserId }}
            showDevConsole={false}
          >
            <CopilotChat
              agentId="hermes"
              labels={{
                modalHeaderTitle: "Hermes",
                welcomeMessageText: "Connected to Hermes.",
                chatInputPlaceholder: "Message Hermes",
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
