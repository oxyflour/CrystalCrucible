import { describe, expect, it, vi } from "vitest";
import { createDefaultChatSessionSnapshot } from "@/lib/chat-session";
import { createDefaultChatWorkspace } from "@/lib/chat-workspace";
import { HERMES_USER_HEADER } from "./user";
import { fetchHermesChatWorkspace, saveHermesChatWorkspace } from "./chat-client";

describe("Hermes chat client", () => {
  it("loads and normalizes the user's chat workspace", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        workspace: {
          version: 2,
          activeSessionId: "missing",
          sessions: [],
        },
      }),
    );

    const workspace = await fetchHermesChatWorkspace({ fetch: fetchImpl, userId: "Alice" });

    expect(fetchImpl).toHaveBeenCalledWith("/api/hermes/chat", {
      headers: { [HERMES_USER_HEADER]: "Alice" },
    });
    expect(workspace.version).toBe(2);
    expect(workspace.activeSessionId).toBe(workspace.sessions[0].id);
    expect(workspace.sessions[0].snapshot.branches[0]).toMatchObject({ id: "main", messages: [] });
  });

  it("migrates legacy snapshot responses for compatibility", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        snapshot: createDefaultChatSessionSnapshot("2026-07-04T00:00:00.000Z"),
      }),
    );

    const workspace = await fetchHermesChatWorkspace({ fetch: fetchImpl, userId: "Alice" });

    expect(workspace.version).toBe(2);
    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.sessions[0].title).toBe("New Session");
  });

  it("saves the user's chat workspace with the Hermes user header", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ updatedAt: "2026-07-04T00:00:00.000Z" }),
    );
    const workspace = createDefaultChatWorkspace("2026-07-04T00:00:00.000Z");

    await expect(
      saveHermesChatWorkspace({ fetch: fetchImpl, userId: "Alice", workspace }),
    ).resolves.toEqual({ updatedAt: "2026-07-04T00:00:00.000Z" });

    expect(fetchImpl).toHaveBeenCalledWith("/api/hermes/chat", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        [HERMES_USER_HEADER]: "Alice",
      },
      body: JSON.stringify({ workspace }),
    });
  });
});
