"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import {
  Group as PanelGroup,
  Panel,
  Separator as PanelResizeHandle,
} from "react-resizable-panels";
import {
  SessionSidebar,
  type ChatWorkspaceSession,
} from "@/components/session-sidebar";

type HermesChatShellProps = {
  sessions: readonly ChatWorkspaceSession[];
  activeSessionId: string | null;
  runningSessionIds: readonly string[];
  onCreateSession: () => void;
  onRemoveSession: (sessionId: string) => void;
  onSelectSession: (sessionId: string) => void;
  children: ReactNode;
};

export function HermesChatShell({
  sessions,
  activeSessionId,
  runningSessionIds,
  onCreateSession,
  onRemoveSession,
  onSelectSession,
  children,
}: HermesChatShellProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const drawerButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const activeSession = sessions.find((session) => session.id === activeSessionId);
  const runningSessionIdSet = new Set(runningSessionIds);

  const closeSidebar = useCallback(() => {
    setIsSidebarOpen(false);
    drawerButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (isSidebarOpen) {
      drawerCloseButtonRef.current?.focus();
    }
  }, [isSidebarOpen]);

  const handleCreateSession = useCallback(() => {
    onCreateSession();
    closeSidebar();
  }, [closeSidebar, onCreateSession]);

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      onSelectSession(sessionId);
      closeSidebar();
    },
    [closeSidebar, onSelectSession],
  );

  const handleRemoveSession = useCallback(
    (sessionId: string) => {
      if (runningSessionIdSet.has(sessionId)) {
        return;
      }
      const session = sessions.find((item) => item.id === sessionId);
      const label = session?.title || "this session";
      if (!window.confirm(`Remove "${label}"?`)) {
        return;
      }
      onRemoveSession(sessionId);
      if (sessionId === activeSessionId) {
        closeSidebar();
      }
    },
    [activeSessionId, closeSidebar, onRemoveSession, runningSessionIdSet, sessions],
  );

  const handleDrawerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        closeSidebar();
      }
    },
    [closeSidebar],
  );

  const renderSidebar = () => (
    <SessionSidebar
      activeSessionId={activeSessionId}
      onCreateSession={handleCreateSession}
      onRemoveSession={handleRemoveSession}
      onSelectSession={handleSelectSession}
      runningSessionIds={runningSessionIds}
      sessions={sessions}
    />
  );

  return (
    <div className="session-shell">
      <PanelGroup className="session-shell__panels" orientation="horizontal">
        <Panel
          className="session-shell__sidebar-panel"
          collapsedSize="0px"
          collapsible
          defaultSize="280px"
          maxSize="380px"
          minSize="220px"
        >
          {renderSidebar()}
        </Panel>
        <PanelResizeHandle
          aria-label="Resize session sidebar"
          className="session-shell__resize-handle"
        />
        <Panel className="session-shell__chat-panel" minSize="320px">
          <header className="session-shell__mobile-bar">
            <button
              aria-expanded={isSidebarOpen}
              aria-label="Open sessions"
              className="session-shell__drawer-button"
              ref={drawerButtonRef}
              onClick={() => setIsSidebarOpen(true)}
              type="button"
            >
              <Menu aria-hidden="true" size={18} />
            </button>
            <span>{activeSession?.title || "Hermes"}</span>
          </header>
          <div className="session-shell__chat-content">{children}</div>
        </Panel>
      </PanelGroup>

      {isSidebarOpen ? (
        <div
          className="session-shell__drawer"
          role="dialog"
          aria-label="Sessions"
          aria-modal="true"
          onKeyDown={handleDrawerKeyDown}
        >
          <button
            aria-label="Close sessions"
            className="session-shell__drawer-backdrop"
            onClick={closeSidebar}
            type="button"
          />
          <div className="session-shell__drawer-panel">
            <button
              aria-label="Close sessions"
              className="session-shell__drawer-close"
              ref={drawerCloseButtonRef}
              onClick={closeSidebar}
              type="button"
            >
              <X aria-hidden="true" size={17} />
            </button>
            {renderSidebar()}
          </div>
        </div>
      ) : null}
    </div>
  );
}
