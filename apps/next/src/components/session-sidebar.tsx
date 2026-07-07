"use client";

import { Activity, MessageSquare, Plus, Trash2 } from "lucide-react";

export type ChatWorkspaceSession = {
  id: string;
  title: string;
  updatedAt: Date | number | string;
};

type SessionSidebarProps = {
  sessions: readonly ChatWorkspaceSession[];
  activeSessionId: string | null;
  runningSessionIds: readonly string[];
  onCreateSession: () => void;
  onRemoveSession: (sessionId: string) => void;
  onSelectSession: (sessionId: string) => void;
};

export function SessionSidebar({
  sessions,
  activeSessionId,
  runningSessionIds,
  onCreateSession,
  onRemoveSession,
  onSelectSession,
}: SessionSidebarProps) {
  const activeSession = sessions.find((session) => session.id === activeSessionId);
  const runningSessionIdSet = new Set(runningSessionIds);

  return (
    <aside className="session-sidebar" aria-label="Hermes sessions">
      <header className="session-sidebar__header">
        <div className="session-sidebar__heading">
          <span className="session-sidebar__eyebrow">Sessions</span>
          <strong>Hermes</strong>
        </div>
        <button
          aria-label="New session"
          className="session-sidebar__new-button"
          onClick={onCreateSession}
          title="New session"
          type="button"
        >
          <Plus aria-hidden="true" size={16} />
          <span>New</span>
        </button>
      </header>

      <nav className="session-sidebar__list" aria-label="Session list">
        {sessions.length ? (
          sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            const isRunning = runningSessionIdSet.has(session.id);

            return (
              <div key={session.id} className="session-sidebar__item">
                <button
                  aria-current={isActive ? "page" : undefined}
                  className={`session-sidebar__row${isActive ? " session-sidebar__row--active" : ""}`}
                  onClick={() => onSelectSession(session.id)}
                  type="button"
                >
                  <MessageSquare aria-hidden="true" className="session-sidebar__row-icon" size={15} />
                  <span className="session-sidebar__row-text">
                    <span className="session-sidebar__row-title">{session.title || "Untitled"}</span>
                    <span className="session-sidebar__row-meta">
                      <time
                        className="session-sidebar__row-date"
                        dateTime={toDateTimeValue(session.updatedAt)}
                      >
                        {formatUpdatedAt(session.updatedAt)}
                      </time>
                      {isRunning ? <span className="session-sidebar__row-state">Running</span> : null}
                    </span>
                  </span>
                </button>
                <button
                  aria-label={`Remove ${session.title || "session"}`}
                  className="session-sidebar__remove-button"
                  disabled={isRunning}
                  onClick={() => onRemoveSession(session.id)}
                  title="Remove session"
                  type="button"
                >
                  <Trash2 aria-hidden="true" size={14} />
                </button>
              </div>
            );
          })
        ) : (
          <div className="session-sidebar__empty">No sessions</div>
        )}
      </nav>

      <footer className="session-sidebar__status-panel" aria-label="Session status">
        <div className="session-sidebar__status-line">
          <Activity aria-hidden="true" size={14} />
          <span>{runningSessionIds.length > 0 ? `Running ${runningSessionIds.length}` : "Ready"}</span>
        </div>
        <div className="session-sidebar__status-meta">
          <span>{sessions.length} sessions</span>
          <span>
            {activeSession
              ? `${activeSession.title || "Untitled"}${runningSessionIdSet.has(activeSession.id) ? " · Running" : ""}`
              : "No active session"}
          </span>
        </div>
      </footer>
    </aside>
  );
}

function formatUpdatedAt(value: ChatWorkspaceSession["updatedAt"]): string {
  const date = toDate(value);
  if (!date) {
    return "Unknown";
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function toDateTimeValue(value: ChatWorkspaceSession["updatedAt"]): string {
  return toDate(value)?.toISOString() ?? "";
}

function toDate(value: ChatWorkspaceSession["updatedAt"]): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
