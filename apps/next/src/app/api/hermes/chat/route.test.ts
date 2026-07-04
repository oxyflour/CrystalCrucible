import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HERMES_USER_HEADER } from "@/lib/hermes/user";
import { handleChatGet, handleChatPut } from "./route";

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "hermes-chat-route-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("/api/hermes/chat", () => {
  it("returns the default chat session for a new user", async () => {
    const dataDir = await tempDir();

    const response = await handleChatGet(
      new Request("http://localhost/api/hermes/chat", {
        headers: { [HERMES_USER_HEADER]: "Route User" },
      }),
      { dataDir },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      snapshot: {
        version: 1,
        activeBranchId: "main",
        branchCounter: 1,
        branches: [{ id: "main", label: "Main", messages: [] }],
      },
    });
  });

  it("saves and restores a user's active branch snapshot", async () => {
    const dataDir = await tempDir();
    const request = new Request("http://localhost/api/hermes/chat", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        [HERMES_USER_HEADER]: "Route User",
      },
      body: JSON.stringify({
        snapshot: {
          version: 1,
          activeBranchId: "fork-1",
          branchCounter: 2,
          branches: [
            { id: "main", label: "Main", createdAt: 0, messages: [] },
            {
              id: "fork-1",
              label: "Fork 1",
              createdAt: 1,
              messages: [{ id: "u1", role: "user", content: "hello" }],
            },
          ],
        },
      }),
    });

    const put = await handleChatPut(request, {
      dataDir,
      updatedAt: "2026-07-04T00:00:00.000Z",
    });
    expect(put.status).toBe(200);
    await expect(put.json()).resolves.toEqual({
      updatedAt: "2026-07-04T00:00:00.000Z",
    });

    const get = await handleChatGet(
      new Request("http://localhost/api/hermes/chat", {
        headers: { [HERMES_USER_HEADER]: "Route User" },
      }),
      { dataDir },
    );

    await expect(get.json()).resolves.toMatchObject({
      snapshot: {
        activeBranchId: "fork-1",
        branchCounter: 2,
        branches: [
          { id: "main", messages: [] },
          { id: "fork-1", messages: [{ id: "u1", role: "user", content: "hello" }] },
        ],
      },
    });
  });
});
