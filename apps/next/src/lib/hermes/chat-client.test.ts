import { describe, expect, it, vi } from "vitest";
import { createDefaultChatSessionSnapshot } from "@/lib/chat-session";
import { HERMES_USER_HEADER } from "./user";
import { fetchHermesChatSnapshot, saveHermesChatSnapshot } from "./chat-client";

describe("Hermes chat client", () => {
  it("loads and normalizes the user's chat snapshot", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        snapshot: {
          version: 1,
          activeBranchId: "missing",
          branchCounter: 1,
          branches: [],
        },
      }),
    );

    const snapshot = await fetchHermesChatSnapshot({ fetch: fetchImpl, userId: "Alice" });

    expect(fetchImpl).toHaveBeenCalledWith("/api/hermes/chat", {
      headers: { [HERMES_USER_HEADER]: "Alice" },
    });
    expect(snapshot.activeBranchId).toBe("main");
    expect(snapshot.branches[0]).toMatchObject({ id: "main", messages: [] });
  });

  it("saves the user's chat snapshot with the Hermes user header", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ updatedAt: "2026-07-04T00:00:00.000Z" }),
    );
    const snapshot = createDefaultChatSessionSnapshot("2026-07-04T00:00:00.000Z");

    await expect(
      saveHermesChatSnapshot({ fetch: fetchImpl, userId: "Alice", snapshot }),
    ).resolves.toEqual({ updatedAt: "2026-07-04T00:00:00.000Z" });

    expect(fetchImpl).toHaveBeenCalledWith("/api/hermes/chat", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        [HERMES_USER_HEADER]: "Alice",
      },
      body: JSON.stringify({ snapshot }),
    });
  });
});
