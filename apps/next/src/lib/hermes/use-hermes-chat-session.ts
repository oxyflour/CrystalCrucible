"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDefaultChatWorkspace,
  normalizeChatWorkspace,
  type ChatWorkspace,
} from "@/lib/chat-workspace";
import { fetchHermesChatWorkspace, saveHermesChatWorkspace } from "./chat-client";

export function useHermesChatSession(
  userId: string,
  onError?: (error: Error) => void,
): {
  chatWorkspace: ChatWorkspace | null;
  isChatWorkspaceLoaded: boolean;
  saveWorkspace: (workspace: ChatWorkspace | ((workspace: ChatWorkspace) => ChatWorkspace)) => void;
} {
  const [chatWorkspace, setChatWorkspace] = useState<ChatWorkspace | null>(null);
  const [isChatWorkspaceLoaded, setIsChatWorkspaceLoaded] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWorkspaceRef = useRef<ChatWorkspace | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!userId) {
      setChatWorkspace(null);
      setIsChatWorkspaceLoaded(false);
      return;
    }

    let cancelled = false;
    setIsChatWorkspaceLoaded(false);
    void fetchHermesChatWorkspace({ userId })
      .then((workspace) => {
        if (cancelled) {
          return;
        }
        setChatWorkspace(workspace);
        setIsChatWorkspaceLoaded(true);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        onErrorRef.current?.(toError(error, "Failed to load chat session"));
        setChatWorkspace(createDefaultChatWorkspace());
        setIsChatWorkspaceLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
  }, []);

  const saveWorkspace = useCallback(
    (workspace: ChatWorkspace | ((workspace: ChatWorkspace) => ChatWorkspace)) => {
      if (!userId) {
        return;
      }
      setChatWorkspace((current) => {
        const base = current ?? createDefaultChatWorkspace();
        const next = normalizeChatWorkspace(
          typeof workspace === "function" ? workspace(base) : workspace,
        );
        pendingWorkspaceRef.current = next;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = setTimeout(() => {
          const latest = pendingWorkspaceRef.current;
          if (!latest) {
            return;
          }
          void saveHermesChatWorkspace({ userId, workspace: latest }).catch((error) => {
            onErrorRef.current?.(toError(error, "Failed to save chat session"));
          });
        }, 350);
        return next;
      });
    },
    [userId],
  );

  return { chatWorkspace, isChatWorkspaceLoaded, saveWorkspace };
}

function toError(error: unknown, fallback: string): Error {
  return error instanceof Error ? error : new Error(String(error || fallback));
}
