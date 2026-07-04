"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDefaultChatSessionSnapshot,
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import { fetchHermesChatSnapshot, saveHermesChatSnapshot } from "./chat-client";

export function useHermesChatSession(
  userId: string,
  onError?: (error: Error) => void,
): {
  chatSnapshot: ChatSessionSnapshot | null;
  isChatSnapshotLoaded: boolean;
  saveSnapshot: (snapshot: ChatSessionSnapshot) => void;
} {
  const [chatSnapshot, setChatSnapshot] = useState<ChatSessionSnapshot | null>(null);
  const [isChatSnapshotLoaded, setIsChatSnapshotLoaded] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!userId) {
      setChatSnapshot(null);
      setIsChatSnapshotLoaded(false);
      return;
    }

    let cancelled = false;
    setIsChatSnapshotLoaded(false);
    void fetchHermesChatSnapshot({ userId })
      .then((snapshot) => {
        if (cancelled) {
          return;
        }
        setChatSnapshot(snapshot);
        setIsChatSnapshotLoaded(true);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        onErrorRef.current?.(toError(error, "Failed to load chat session"));
        setChatSnapshot(createDefaultChatSessionSnapshot());
        setIsChatSnapshotLoaded(true);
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

  const saveSnapshot = useCallback(
    (snapshot: ChatSessionSnapshot) => {
      if (!userId) {
        return;
      }
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        void saveHermesChatSnapshot({ userId, snapshot }).catch((error) => {
          onErrorRef.current?.(toError(error, "Failed to save chat session"));
        });
      }, 350);
    },
    [userId],
  );

  return { chatSnapshot, isChatSnapshotLoaded, saveSnapshot };
}

function toError(error: unknown, fallback: string): Error {
  return error instanceof Error ? error : new Error(String(error || fallback));
}
