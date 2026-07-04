import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAIN_BRANCH_ID, normalizeChatSessionSnapshot } from "@/lib/chat-session";
import {
  chatSessionFilePath,
  readChatSessionSnapshot,
  writeChatSessionSnapshot,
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
  it("returns a default snapshot when the session file is missing or invalid", async () => {
    const dataDir = await tempDir();

    const missing = await readChatSessionSnapshot({ dataDir, userId: "Alice Example" });
    expect(missing.activeBranchId).toBe(MAIN_BRANCH_ID);
    expect(missing.branches[0].messages).toEqual([]);

    const filePath = chatSessionFilePath(dataDir, "Alice Example");
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, "{not json", "utf8");

    const invalid = await readChatSessionSnapshot({ dataDir, userId: "Alice Example" });
    expect(invalid.activeBranchId).toBe(MAIN_BRANCH_ID);
    expect(invalid.branches[0].messages).toEqual([]);
  });

  it("writes snapshots atomically under the user's Hermes home", async () => {
    const dataDir = await tempDir();
    const snapshot = normalizeChatSessionSnapshot({
      version: 1,
      activeBranchId: MAIN_BRANCH_ID,
      branchCounter: 1,
      branches: [
        {
          id: MAIN_BRANCH_ID,
          label: "Main",
          createdAt: 0,
          messages: [{ id: "u1", role: "user", content: "hello" }],
        },
      ],
    });

    const saved = await writeChatSessionSnapshot({
      dataDir,
      userId: "Alice Example",
      snapshot,
      updatedAt: "2026-07-04T00:00:00.000Z",
    });

    expect(saved.updatedAt).toBe("2026-07-04T00:00:00.000Z");
    await expect(readFile(chatSessionFilePath(dataDir, "Alice Example"), "utf8")).resolves.toContain(
      '"content": "hello"',
    );
  });

  it("stores attachment references without base64 and hydrates them on read", async () => {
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

    await writeChatSessionSnapshot({
      dataDir,
      userId: "Alice",
      snapshot,
      updatedAt: "2026-07-04T00:00:00.000Z",
    });

    const persisted = await readFile(chatSessionFilePath(dataDir, "Alice"), "utf8");
    expect(persisted).not.toContain("base64-image");
    expect(persisted).toContain('"type": "attachment"');

    const restored = await readChatSessionSnapshot({ dataDir, userId: "Alice" });
    expect(restored.branches[0].messages[0].content[0]).toMatchObject({
      source: {
        type: "data",
        value: Buffer.from("image-bytes").toString("base64"),
        mimeType: "image/png",
      },
    });
  });
});
