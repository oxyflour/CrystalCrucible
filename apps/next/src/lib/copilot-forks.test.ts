import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAIN_BRANCH_ID,
  createChatBranch,
  createAssistantFork,
  createUserEditFork,
  extractUserMessageText,
  getCopilotChatThreadId,
  makeBranchLabel,
  replaceBranchMessages,
} from "./copilot-forks";

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

type TestMessage =
  | { id: string; role: "user"; content: string | Array<{ type: string; text?: string }> }
  | { id: string; role: "assistant"; content?: string }
  | { id: string; role: "tool"; content: string; toolCallId: string };

const messages: TestMessage[] = [
  { id: "u1", role: "user", content: "first" },
  { id: "a1", role: "assistant", content: "first answer" },
  { id: "u2", role: "user", content: "second" },
  { id: "a2", role: "assistant", content: "second answer" },
];

describe("copilot fork helpers", () => {
  it("creates an assistant fork through the selected assistant message", () => {
    const fork = createAssistantFork(messages, "a1");

    expect(fork?.sourceMessageId).toBe("a1");
    expect(fork?.messages.map((message) => message.id)).toEqual(["u1", "a1"]);
    expect(fork?.messages).not.toBe(messages);
    expect(fork?.messages[0]).not.toBe(messages[0]);
  });

  it("creates a user edit fork before the selected user message and returns editable text", () => {
    const fork = createUserEditFork(messages, "u2");

    expect(fork?.sourceMessageId).toBe("u2");
    expect(fork?.inputText).toBe("second");
    expect(fork?.messages.map((message) => message.id)).toEqual(["u1", "a1"]);
  });

  it("extracts text parts from multimodal user messages", () => {
    const content = [
      { type: "text", text: "describe " },
      { type: "image" },
      { type: "text", text: "this" },
    ];

    expect(extractUserMessageText({ id: "u3", role: "user", content })).toBe("describe this");
  });

  it("returns null when the requested fork source is not found", () => {
    expect(createAssistantFork(messages, "missing")).toBeNull();
    expect(createUserEditFork(messages, "missing")).toBeNull();
  });

  it("creates stable branch labels from branch counts", () => {
    expect(makeBranchLabel(0)).toBe("Main");
    expect(makeBranchLabel(1)).toBe("Fork 1");
    expect(makeBranchLabel(12)).toBe("Fork 12");
  });

  it("creates chat branch snapshots with cloned messages", () => {
    const branch = createChatBranch({
      id: MAIN_BRANCH_ID,
      label: "Main",
      messages,
      createdAt: 100,
    });

    expect(branch).toMatchObject({
      id: "main",
      label: "Main",
      sourceMessageId: undefined,
      createdAt: 100,
    });
    expect(branch.messages.map((message) => message.id)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(branch.messages).not.toBe(messages);
    expect(branch.messages[0]).not.toBe(messages[0]);
  });

  it("replaces one branch snapshot without mutating the branch list", () => {
    const originalBranches = [
      createChatBranch({ id: "main", label: "Main", messages: [messages[0]], createdAt: 1 }),
      createChatBranch({ id: "fork-1", label: "Fork 1", messages: [messages[1]], createdAt: 2 }),
    ];

    const updated = replaceBranchMessages(originalBranches, "fork-1", [messages[2], messages[3]]);

    expect(updated).not.toBe(originalBranches);
    expect(updated[0]).toBe(originalBranches[0]);
    expect(updated[1].messages.map((message) => message.id)).toEqual(["u2", "a2"]);
    expect(originalBranches[1].messages.map((message) => message.id)).toEqual(["a1"]);
    expect(updated[1].messages[0]).not.toBe(messages[2]);
  });

  it("keeps local fork branches out of CopilotChat thread reconnects", () => {
    expect(getCopilotChatThreadId(MAIN_BRANCH_ID)).toBeUndefined();
    expect(getCopilotChatThreadId("fork-1")).toBeUndefined();
  });

  it("keeps fork slot components stable across message updates", () => {
    const source = [
      "src/components/copilot-message-forks.tsx",
      "src/components/forkable-chat-view.tsx",
    ]
      .map((file) => readFileSync(resolve(repoDir, file), "utf8"))
      .join("\n");

    expect(source).not.toContain("UseAgentUpdate.OnMessagesChanged");
    expect(source).toContain("currentMessagesRef.current");
    expect(source).not.toContain("[currentMessages,");
    expect(source).not.toContain(", currentMessages]");
  });

  it("keeps fork persistence in local snapshots instead of Copilot thread ids", () => {
    const source = readFileSync(
      resolve(repoDir, "src/components/copilot-message-forks.tsx"),
      "utf8",
    );

    expect(source).toContain("initialSnapshot");
    expect(source).toContain("onSnapshotChange");
    expect(source).toContain("withStableActiveBranchMessages");
    expect(getCopilotChatThreadId("fork-1")).toBeUndefined();
  });

  it("exposes chat run state with session ownership", () => {
    const source = readFileSync(
      resolve(repoDir, "src/components/copilot-message-forks.tsx"),
      "utf8",
    );

    expect(source).toContain("sessionId");
    expect(source).toContain("onRunStateChange");
    expect(source).toContain("onRunStateChange?.(sessionId, agent.isRunning)");
  });

  it("does not persist observed messages before loading the selected session snapshot", () => {
    const source = readFileSync(
      resolve(repoDir, "src/components/copilot-message-forks.tsx"),
      "utf8",
    );
    const loadGuardIndex = source.indexOf("if (!didLoadInitialMessagesRef.current)");
    const observeGuardIndex = source.indexOf("if (!didObserveInitialMessagesRef.current)");

    expect(loadGuardIndex).toBeGreaterThan(-1);
    expect(loadGuardIndex).toBeLessThan(observeGuardIndex);
  });

  it("does not persist the initial observed messages after loading a session snapshot", () => {
    const source = readFileSync(
      resolve(repoDir, "src/components/copilot-message-forks.tsx"),
      "utf8",
    );
    const observeGuardIndex = source.indexOf("if (!didObserveInitialMessagesRef.current)");
    const markObservedIndex = source.indexOf(
      "didObserveInitialMessagesRef.current = true;",
      observeGuardIndex,
    );
    const skipInitialObservedMessagesIndex = source.indexOf("return;", markObservedIndex);
    const persistIndex = source.indexOf(
      "const savedBranches = replaceBranchMessages",
      observeGuardIndex,
    );

    expect(observeGuardIndex).toBeGreaterThan(-1);
    expect(markObservedIndex).toBeGreaterThan(observeGuardIndex);
    expect(skipInitialObservedMessagesIndex).toBeGreaterThan(markObservedIndex);
    expect(skipInitialObservedMessagesIndex).toBeLessThan(persistIndex);
  });

  it("retries initial snapshot loading when the agent leaves running state", () => {
    const source = readFileSync(
      resolve(repoDir, "src/components/copilot-message-forks.tsx"),
      "utf8",
    );
    const initialLoadIndex = source.indexOf(
      "loadAgentMessages(agent, activeBranch?.messages ?? [])",
    );
    const dependencyIndex = source.indexOf("}, [agent, agent.isRunning]);", initialLoadIndex);

    expect(initialLoadIndex).toBeGreaterThan(-1);
    expect(dependencyIndex).toBeGreaterThan(initialLoadIndex);
  });

  it("wires Hermes console through the workspace session shell", () => {
    const source = readFileSync(resolve(repoDir, "src/components/hermes-console.tsx"), "utf8");

    expect(source).toContain("useHermesChatSession");
    expect(source).toContain("<HermesChatShell");
    expect(source).toContain("activeSessionId={chatWorkspace.activeSessionId}");
    expect(source).toContain("<HermesSessionHost");
    expect(source).toContain("runningSessionIds={runningSessionIds}");
    expect(source).toContain("initialSnapshot={session.snapshot}");
    expect(source).toContain("onSnapshotChange={handleSnapshotChange}");
    expect(source).toContain("onRunStateChange={handleRunStateChange}");
  });
});
