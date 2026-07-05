import { describe, expect, it } from "vitest";
import {
  MAIN_BRANCH_ID,
  normalizeChatSessionSnapshot,
  type ChatSessionSnapshot,
} from "./chat-session";
import {
  createDefaultChatWorkspace,
  deriveChatWorkspaceSessionTitle,
  normalizeChatWorkspace,
} from "./chat-workspace";
import {
  addChatWorkspaceSession,
  isChatSessionSnapshotContentEqual,
  removeChatWorkspaceSession,
  replaceChatWorkspaceSessionSnapshot,
  selectChatWorkspaceSession,
} from "./chat-workspace-actions";

describe("chat workspaces", () => {
  it("creates a default workspace with one blank active session", () => {
    const workspace = createDefaultChatWorkspace("2026-07-04T00:00:00.000Z");

    expect(workspace).toMatchObject({
      version: 2,
      updatedAt: "2026-07-04T00:00:00.000Z",
      sessions: [
        {
          title: "New Session",
          createdAt: "2026-07-04T00:00:00.000Z",
          updatedAt: "2026-07-04T00:00:00.000Z",
          snapshot: {
            version: 1,
            activeBranchId: MAIN_BRANCH_ID,
            branches: [{ id: MAIN_BRANCH_ID, messages: [] }],
          },
        },
      ],
    });
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
  });

  it("normalizes active session, titles, and descending session order", () => {
    const workspace = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "missing",
      updatedAt: "2026-07-01T00:00:00.000Z",
      sessions: [
        session("old", "Older title", "2026-07-03T00:00:00.000Z"),
        session("new", "Newest title", "2026-07-04T00:00:00.000Z"),
      ],
    });

    expect(workspace.sessions.map((item) => item.id)).toEqual(["new", "old"]);
    expect(workspace.activeSessionId).toBe("new");
    expect(workspace.updatedAt).toBe("2026-07-04T00:00:00.000Z");
    expect(workspace.sessions.map((item) => item.title)).toEqual(["Newest title", "Older title"]);
  });

  it("replaces an empty workspace with a blank session", () => {
    const workspace = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "",
      sessions: [],
    });

    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
    expect(workspace.sessions[0].title).toBe("New Session");
  });

  it("migrates a legacy chat snapshot into a one-session workspace", () => {
    const legacy = snapshot("Hello\nlegacy workspace", "2026-07-04T01:00:00.000Z");

    const workspace = normalizeChatWorkspace(legacy);

    expect(workspace.version).toBe(2);
    expect(workspace.updatedAt).toBe("2026-07-04T01:00:00.000Z");
    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
    expect(workspace.sessions[0]).toMatchObject({
      title: "Hello legacy workspace",
      createdAt: "2026-07-04T01:00:00.000Z",
      updatedAt: "2026-07-04T01:00:00.000Z",
      snapshot: legacy,
    });
  });

  it("derives titles from main branch first and then the earliest available branch", () => {
    const mainWins = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: MAIN_BRANCH_ID,
      branchCounter: 2,
      updatedAt: "2026-07-04T00:00:00.000Z",
      branches: [
        {
          id: "fork-1",
          label: "Fork 1",
          createdAt: 1,
          messages: [message("fork", "Fork title")],
        },
        {
          id: MAIN_BRANCH_ID,
          label: "Main",
          createdAt: 2,
          messages: [message("assistant", "ignored", "assistant"), message("main", "Main\n title")],
        },
      ],
    });
    const fallback = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: "fork-2",
      branchCounter: 2,
      updatedAt: "2026-07-04T00:00:00.000Z",
      branches: [
        {
          id: "fork-2",
          label: "Fork 2",
          createdAt: 20,
          messages: [message("late", "Late branch")],
        },
        {
          id: "fork-1",
          label: "Fork 1",
          createdAt: 2,
          messages: [message("early", [{ type: "text", text: " Earliest \n branch " }])],
        },
      ],
    });

    expect(deriveChatWorkspaceSessionTitle(mainWins)).toBe("Main title");
    expect(deriveChatWorkspaceSessionTitle(fallback)).toBe("Earliest branch");
    expect(deriveChatWorkspaceSessionTitle(normalizeChatSessionSnapshot({ version: 1 }))).toBe(
      "New Session",
    );
  });

  it("creates a blank active session without copying the current one", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "existing",
      sessions: [session("existing", "Existing chat", "2026-07-03T00:00:00.000Z")],
    });

    const workspace = addChatWorkspaceSession(existing, "2026-07-04T00:00:00.000Z");

    expect(workspace.sessions).toHaveLength(2);
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
    expect(workspace.sessions[0]).toMatchObject({
      title: "New Session",
      createdAt: "2026-07-04T00:00:00.000Z",
      updatedAt: "2026-07-04T00:00:00.000Z",
      snapshot: {
        activeBranchId: MAIN_BRANCH_ID,
        branches: [{ id: MAIN_BRANCH_ID, messages: [] }],
      },
    });
    expect(workspace.sessions[1].id).toBe("existing");
  });

  it("selects only existing sessions", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "first",
      sessions: [
        session("first", "First", "2026-07-03T00:00:00.000Z"),
        session("second", "Second", "2026-07-04T00:00:00.000Z"),
      ],
    });

    const selected = selectChatWorkspaceSession(existing, "first");
    const ignored = selectChatWorkspaceSession(existing, "missing");

    expect(selected.activeSessionId).toBe("first");
    expect(ignored.activeSessionId).toBe(existing.activeSessionId);
  });

  it("removes inactive sessions without changing the active session", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "active",
      sessions: [
        session("active", "Active", "2026-07-04T00:00:00.000Z"),
        session("remove-me", "Remove me", "2026-07-03T00:00:00.000Z"),
      ],
    });

    const workspace = removeChatWorkspaceSession(existing, "remove-me");

    expect(workspace.activeSessionId).toBe("active");
    expect(workspace.sessions.map((item) => item.id)).toEqual(["active"]);
  });

  it("removes the active session and selects the most recent remaining session", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "active",
      sessions: [
        session("old", "Old", "2026-07-02T00:00:00.000Z"),
        session("new", "New", "2026-07-04T00:00:00.000Z"),
        session("active", "Active", "2026-07-03T00:00:00.000Z"),
      ],
    });

    const workspace = removeChatWorkspaceSession(existing, "active");

    expect(workspace.activeSessionId).toBe("new");
    expect(workspace.sessions.map((item) => item.id)).toEqual(["new", "old"]);
  });

  it("removing the last session creates a blank active session", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "only",
      sessions: [session("only", "Only", "2026-07-03T00:00:00.000Z")],
    });

    const workspace = removeChatWorkspaceSession(existing, "only", "2026-07-04T00:00:00.000Z");

    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
    expect(workspace.sessions[0]).toMatchObject({
      title: "New Session",
      createdAt: "2026-07-04T00:00:00.000Z",
      snapshot: { branches: [{ id: MAIN_BRANCH_ID, messages: [] }] },
    });
  });

  it("replaces a session snapshot and refreshes its title and timestamp", () => {
    const existing = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "old",
      sessions: [
        session("old", "Old", "2026-07-03T00:00:00.000Z"),
        session("active", "Before", "2026-07-02T00:00:00.000Z"),
      ],
    });
    const nextSnapshot = snapshot("Updated title", "2026-07-04T00:00:00.000Z");

    const workspace = replaceChatWorkspaceSessionSnapshot(
      existing,
      "active",
      nextSnapshot,
      "2026-07-04T00:00:00.000Z",
    );

    expect(workspace.activeSessionId).toBe(existing.activeSessionId);
    expect(workspace.updatedAt).toBe("2026-07-04T00:00:00.000Z");
    expect(workspace.sessions.map((item) => item.id)).toEqual(["active", "old"]);
    expect(workspace.sessions[0]).toMatchObject({
      id: "active",
      title: "Updated title",
      updatedAt: "2026-07-04T00:00:00.000Z",
      snapshot: nextSnapshot,
    });
  });

  it("treats snapshots with only updatedAt changes as unchanged content", () => {
    const previous = snapshot("Same title", "2026-07-03T00:00:00.000Z");
    const sameContent = normalizeChatSessionSnapshot({
      ...previous,
      updatedAt: "2026-07-04T00:00:00.000Z",
    });
    const changedContent = snapshot("Different title", "2026-07-04T00:00:00.000Z");

    expect(isChatSessionSnapshotContentEqual(previous, sameContent)).toBe(true);
    expect(isChatSessionSnapshotContentEqual(previous, changedContent)).toBe(false);
  });
});

function session(id: string, title: string, updatedAt: string) {
  return {
    id,
    title: "stale stored title",
    createdAt: updatedAt,
    updatedAt,
    snapshot: snapshot(title, updatedAt),
  };
}

function snapshot(title: string, updatedAt: string): ChatSessionSnapshot {
  return normalizeChatSessionSnapshot({
    version: 1,
    activeBranchId: MAIN_BRANCH_ID,
    branchCounter: 1,
    updatedAt,
    branches: [
      {
        id: MAIN_BRANCH_ID,
        label: "Main",
        createdAt: 0,
        messages: [message("u1", title)],
      },
    ],
  });
}

function message(id: string, content: unknown, role = "user") {
  return { id, role, content };
}
