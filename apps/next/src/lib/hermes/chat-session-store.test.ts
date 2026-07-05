import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAIN_BRANCH_ID, normalizeChatSessionSnapshot } from "@/lib/chat-session";
import { normalizeChatWorkspace } from "@/lib/chat-workspace";
import {
  chatSessionFilePath,
  readChatWorkspace,
  writeChatWorkspace,
} from "./chat-session-store";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-chat-session-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("chat session store", () => {
  it("returns a default workspace when the session file is missing or invalid", async () => {
    const dataDir = await tempDir();

    const missing = await readChatWorkspace({ dataDir, userId: "Alice Example" });
    expect(missing.version).toBe(2);
    expect(missing.activeSessionId).toBe(missing.sessions[0].id);
    expect(missing.sessions[0].snapshot.activeBranchId).toBe(MAIN_BRANCH_ID);
    expect(missing.sessions[0].snapshot.branches[0].messages).toEqual([]);

    const filePath = chatSessionFilePath(dataDir, "Alice Example");
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, "{not json", "utf8");

    const invalid = await readChatWorkspace({ dataDir, userId: "Alice Example" });
    expect(invalid.version).toBe(2);
    expect(invalid.sessions[0].title).toBe("New Session");
  });

  it("migrates legacy snapshot files into a one-session workspace", async () => {
    const dataDir = await tempDir();
    const filePath = chatSessionFilePath(dataDir, "Alice Example");
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(
      filePath,
      JSON.stringify(
        normalizeChatSessionSnapshot({
          version: 1,
          activeBranchId: MAIN_BRANCH_ID,
          branchCounter: 1,
          updatedAt: "2026-07-04T00:00:00.000Z",
          branches: [
            {
              id: MAIN_BRANCH_ID,
              label: "Main",
              createdAt: 0,
              messages: [{ id: "u1", role: "user", content: "legacy title" }],
            },
          ],
        }),
      ),
      "utf8",
    );

    const workspace = await readChatWorkspace({ dataDir, userId: "Alice Example" });

    expect(workspace.version).toBe(2);
    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.sessions[0].title).toBe("legacy title");
    expect(workspace.sessions[0].snapshot.branches[0].messages[0]).toMatchObject({
      content: "legacy title",
    });
  });

  it("writes workspaces atomically under the user's Hermes home", async () => {
    const dataDir = await tempDir();
    const workspace = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "session-1",
      sessions: [
        {
          id: "session-1",
          title: "stale",
          createdAt: "2026-07-04T00:00:00.000Z",
          updatedAt: "2026-07-04T00:00:00.000Z",
          snapshot: normalizeChatSessionSnapshot({
            version: 1,
            activeBranchId: MAIN_BRANCH_ID,
            branchCounter: 1,
            branches: [
              {
                id: MAIN_BRANCH_ID,
                label: "Main",
                createdAt: 0,
                messages: [{ id: "u1", role: "user", content: "hello workspace" }],
              },
            ],
          }),
        },
      ],
    });

    const saved = await writeChatWorkspace({
      dataDir,
      userId: "Alice Example",
      workspace,
      updatedAt: "2026-07-04T01:00:00.000Z",
    });

    expect(saved.updatedAt).toBe("2026-07-04T01:00:00.000Z");
    await expect(readFile(chatSessionFilePath(dataDir, "Alice Example"), "utf8")).resolves.toContain(
      '"version": 2',
    );
    await expect(readFile(chatSessionFilePath(dataDir, "Alice Example"), "utf8")).resolves.toContain(
      '"title": "hello workspace"',
    );
  });

  it("stores attachment references without base64 and hydrates them inside workspace sessions", async () => {
    const dataDir = await tempDir();
    const attachmentDir = path.join(dataDir, "alice", "attachments", "att-1");
    await mkdir(attachmentDir, { recursive: true });
    await writeFile(path.join(attachmentDir, "image.png"), "image-bytes");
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
    const workspace = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "session-1",
      sessions: [
        {
          id: "session-1",
          title: "image",
          createdAt: "2026-07-04T00:00:00.000Z",
          updatedAt: "2026-07-04T00:00:00.000Z",
          snapshot,
        },
      ],
    });

    await writeChatWorkspace({
      dataDir,
      userId: "Alice",
      workspace,
      updatedAt: "2026-07-04T00:00:00.000Z",
    });

    const persisted = await readFile(chatSessionFilePath(dataDir, "Alice"), "utf8");
    expect(persisted).not.toContain("base64-image");
    expect(persisted).toContain('"type": "attachment"');

    const restored = await readChatWorkspace({ dataDir, userId: "Alice" });
    expect(restored.sessions[0].snapshot.branches[0].messages[0].content[0]).toMatchObject({
      source: {
        type: "data",
        value: Buffer.from("image-bytes").toString("base64"),
        mimeType: "image/png",
      },
    });
  });
});
