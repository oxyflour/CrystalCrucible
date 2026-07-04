import { describe, expect, it } from "vitest";
import {
  MAIN_BRANCH_ID,
  createChatBranch,
  createDefaultChatSessionSnapshot,
  normalizeChatSessionSnapshot,
  sanitizeChatSessionSnapshotForPersistence,
  withStableActiveBranchMessages,
} from "./chat-session";

describe("chat session snapshots", () => {
  it("creates a default snapshot with an empty main branch", () => {
    const snapshot = createDefaultChatSessionSnapshot("2026-07-04T00:00:00.000Z");

    expect(snapshot).toEqual({
      version: 1,
      activeBranchId: MAIN_BRANCH_ID,
      branchCounter: 1,
      updatedAt: "2026-07-04T00:00:00.000Z",
      branches: [
        {
          id: MAIN_BRANCH_ID,
          label: "Main",
          messages: [],
          createdAt: 0,
        },
      ],
    });
  });

  it("normalizes invalid snapshots back to the default branch", () => {
    const snapshot = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: "missing",
      branchCounter: -1,
      branches: [
        {
          id: "fork-1",
          label: "",
          messages: [{ id: "u1", role: "user", content: "hello" }],
          createdAt: 12,
        },
      ],
    });

    expect(snapshot.activeBranchId).toBe(MAIN_BRANCH_ID);
    expect(snapshot.branchCounter).toBe(2);
    expect(snapshot.branches.map((branch) => branch.id)).toEqual([MAIN_BRANCH_ID, "fork-1"]);
    expect(snapshot.branches[1].label).toBe("Fork 1");
  });

  it("merges active agent messages into the active branch before saving", () => {
    const snapshot = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: "fork-1",
      branchCounter: 2,
      branches: [
        createChatBranch({ id: MAIN_BRANCH_ID, label: "Main", messages: [], createdAt: 0 }),
        createChatBranch({ id: "fork-1", label: "Fork 1", messages: [], createdAt: 1 }),
      ],
    });

    const saved = withStableActiveBranchMessages(
      snapshot,
      "fork-1",
      [
        { id: "u1", role: "user", content: "hello" },
        { id: "a1", role: "assistant", content: "hi" },
      ],
      false,
    );

    expect(saved.branches.find((branch) => branch.id === "fork-1")?.messages).toEqual([
      { id: "u1", role: "user", content: "hello" },
      { id: "a1", role: "assistant", content: "hi" },
    ]);
  });

  it("keeps the latest user message but drops an in-flight assistant reply", () => {
    const snapshot = createDefaultChatSessionSnapshot("2026-07-04T00:00:00.000Z");

    const saved = withStableActiveBranchMessages(
      snapshot,
      MAIN_BRANCH_ID,
      [
        { id: "u1", role: "user", content: "hello" },
        { id: "a1", role: "assistant", content: "hi" },
        { id: "u2", role: "user", content: "continue" },
        { id: "a2", role: "assistant", content: "partial" },
      ],
      true,
    );

    expect(saved.branches[0].messages.map((message) => message.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("replaces persisted attachment data sources with references", () => {
    const snapshot = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: MAIN_BRANCH_ID,
      branchCounter: 1,
      branches: [
        {
          id: MAIN_BRANCH_ID,
          label: "Main",
          createdAt: 0,
          messages: [
            {
              id: "u1",
              role: "user",
              content: [
                { type: "text", text: "see image" },
                {
                  type: "image",
                  source: {
                    type: "data",
                    value: "base64-image",
                    mimeType: "image/png",
                    metadata: {
                      attachmentId: "att-1",
                      filename: "image.png",
                      originalMimeType: "image/png",
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    const persisted = sanitizeChatSessionSnapshotForPersistence(snapshot);
    const image = persisted.branches[0].messages[0].content[1];

    expect(image).toMatchObject({
      source: {
        type: "attachment",
        attachmentId: "att-1",
        filename: "image.png",
        mimeType: "image/png",
      },
    });
    expect(JSON.stringify(persisted)).not.toContain("base64-image");
  });
});
