import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeChatWorkspace } from "@/lib/chat-workspace";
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
  it("returns the default chat workspace for a new user", async () => {
    const dataDir = await tempDir();

    const response = await handleChatGet(
      new Request("http://localhost/api/hermes/chat", {
        headers: { [HERMES_USER_HEADER]: "Route User" },
      }),
      { dataDir },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      workspace: {
        version: 2,
        sessions: [
          {
            title: "New Session",
            snapshot: {
              activeBranchId: "main",
              branchCounter: 1,
              branches: [{ id: "main", label: "Main", messages: [] }],
            },
          },
        ],
      },
    });
  });

  it("saves and restores a user's active workspace session", async () => {
    const dataDir = await tempDir();
    const workspace = normalizeChatWorkspace({
      version: 2,
      activeSessionId: "session-2",
      sessions: [
        {
          id: "session-1",
          title: "Main session",
          createdAt: "2026-07-03T00:00:00.000Z",
          updatedAt: "2026-07-03T00:00:00.000Z",
          snapshot: {
            version: 1,
            activeBranchId: "main",
            branchCounter: 1,
            branches: [{ id: "main", label: "Main", createdAt: 0, messages: [] }],
          },
        },
        {
          id: "session-2",
          title: "Fork session",
          createdAt: "2026-07-04T00:00:00.000Z",
          updatedAt: "2026-07-04T00:00:00.000Z",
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
                messages: [{ id: "u1", role: "user", content: "hello workspace" }],
              },
            ],
          },
        },
      ],
    });
    const request = new Request("http://localhost/api/hermes/chat", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        [HERMES_USER_HEADER]: "Route User",
      },
      body: JSON.stringify({ workspace }),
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

    const body = await get.json();
    expect(body.workspace.activeSessionId).toBe("session-2");
    expect(body.workspace.sessions.map((session: { id: string }) => session.id)).toEqual([
      "session-2",
      "session-1",
    ]);
    expect(body.workspace.sessions[0]).toMatchObject({
      id: "session-2",
      title: "hello workspace",
      snapshot: {
        activeBranchId: "fork-1",
        branchCounter: 2,
        branches: [
          { id: "main", messages: [] },
          {
            id: "fork-1",
            messages: [{ id: "u1", role: "user", content: "hello workspace" }],
          },
        ],
      },
    });
  });
});
