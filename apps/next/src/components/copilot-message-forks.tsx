"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentProps } from "react";
import {
  CopilotChat,
  UseAgentUpdate,
  useAgent,
} from "@copilotkit/react-core/v2";
import { ForkableChatView } from "@/components/forkable-chat-view";
import {
  normalizeChatSessionSnapshot,
  withStableActiveBranchMessages,
  type ChatSessionSnapshot,
} from "@/lib/chat-session";
import {
  MAIN_BRANCH_ID,
  type ChatBranch,
  type ForkableMessage,
  createAssistantFork,
  createChatBranch,
  createUserEditFork,
  getCopilotChatThreadId,
  makeBranchLabel,
  replaceBranchMessages,
} from "@/lib/copilot-forks";

type CopilotChatProps = ComponentProps<typeof CopilotChat>;
type CopilotChatViewProps = ComponentProps<typeof CopilotChat.View>;
type Agent = ReturnType<typeof useAgent>["agent"];
type ForkableCopilotChatProps = CopilotChatProps & {
  initialSnapshot?: ChatSessionSnapshot | null;
  onSnapshotChange?: (sessionId: string, snapshot: ChatSessionSnapshot) => void;
  onRunStateChange?: (sessionId: string, isRunning: boolean) => void;
  sessionId: string;
};

export function ForkableCopilotChat({
  agentId = "hermes",
  initialSnapshot,
  onRunStateChange,
  onSnapshotChange,
  sessionId,
  ...props
}: ForkableCopilotChatProps) {
  const { agent } = useAgent({
    agentId,
    updates: [UseAgentUpdate.OnRunStatusChanged],
  });
  const initialSessionRef = useRef<ChatSessionSnapshot | null>(null);
  if (initialSessionRef.current === null) {
    initialSessionRef.current = normalizeChatSessionSnapshot(initialSnapshot);
  }
  const [branches, setBranches] = useState<ChatBranch[]>(
    () => initialSessionRef.current?.branches ?? [],
  );
  const [activeBranchId, setActiveBranchId] = useState(
    () => initialSessionRef.current?.activeBranchId ?? MAIN_BRANCH_ID,
  );
  const branchCounterRef = useRef(initialSessionRef.current?.branchCounter ?? 1);
  const initialActiveMessageCountRef = useRef(
    initialSessionRef.current?.branches.find(
      (branch) => branch.id === initialSessionRef.current?.activeBranchId,
    )?.messages.length ?? 0,
  );
  const branchesRef = useRef(branches);
  const activeBranchIdRef = useRef(activeBranchId);
  const didLoadInitialMessagesRef = useRef(false);
  const didObserveInitialMessagesRef = useRef(false);

  branchesRef.current = branches;
  activeBranchIdRef.current = activeBranchId;

  useEffect(() => {
    onRunStateChange?.(sessionId, agent.isRunning);
  }, [agent.isRunning, onRunStateChange, sessionId]);

  useEffect(() => {
    if (didLoadInitialMessagesRef.current || agent.isRunning) {
      return;
    }
    const activeBranch = branchesRef.current.find((branch) => branch.id === activeBranchIdRef.current);
    loadAgentMessages(agent, activeBranch?.messages ?? []);
    didLoadInitialMessagesRef.current = true;
  }, [agent, agent.isRunning]);

  const emitSnapshot = useCallback(
    (
      nextBranches: readonly ChatBranch[],
      nextActiveBranchId: string,
      activeMessages: readonly ForkableMessage[],
      isRunning: boolean,
    ) => {
      if (!onSnapshotChange) {
        return;
      }
      const snapshot = normalizeChatSessionSnapshot({
        version: 1,
        activeBranchId: nextActiveBranchId,
        branchCounter: branchCounterRef.current,
        branches: nextBranches,
        updatedAt: new Date().toISOString(),
      });
      onSnapshotChange(sessionId, withStableActiveBranchMessages(
        snapshot,
        nextActiveBranchId,
        activeMessages,
        isRunning,
      ));
    },
    [onSnapshotChange, sessionId],
  );

  const selectBranch = useCallback(
    (branchId: string) => {
      if (branchId === activeBranchId || agent.isRunning) {
        return;
      }
      const savedBranches = replaceBranchMessages(
        branches,
        activeBranchId,
        agent.messages as ForkableMessage[],
      );
      const nextBranch = savedBranches.find((branch) => branch.id === branchId);
      if (!nextBranch) {
        return;
      }
      loadAgentMessages(agent, nextBranch.messages);
      branchesRef.current = savedBranches;
      activeBranchIdRef.current = branchId;
      setBranches(savedBranches);
      setActiveBranchId(branchId);
      emitSnapshot(savedBranches, branchId, nextBranch.messages, false);
    },
    [activeBranchId, agent, branches, emitSnapshot],
  );

  const forkAssistant = useCallback(
    (sourceMessageId: string, currentMessages: readonly ForkableMessage[]) => {
      if (agent.isRunning) {
        return;
      }
      const fork = createAssistantFork(currentMessages, sourceMessageId);
      if (!fork) {
        return;
      }
      const savedBranches = replaceBranchMessages(branches, activeBranchId, currentMessages);
      const branch = createChatBranch({
        id: createForkBranchId(branchCounterRef.current++),
        label: makeBranchLabel(savedBranches.length),
        messages: fork.messages,
        sourceMessageId: fork.sourceMessageId,
      });
      const nextBranches = [...savedBranches, branch];
      loadAgentMessages(agent, branch.messages);
      branchesRef.current = nextBranches;
      activeBranchIdRef.current = branch.id;
      setBranches(nextBranches);
      setActiveBranchId(branch.id);
      emitSnapshot(nextBranches, branch.id, branch.messages, false);
    },
    [activeBranchId, agent, branches, emitSnapshot],
  );

  const editUser = useCallback(
    (sourceMessageId: string, currentMessages: readonly ForkableMessage[]): string | null => {
      if (agent.isRunning) {
        return null;
      }
      const fork = createUserEditFork(currentMessages, sourceMessageId);
      if (!fork) {
        return null;
      }
      const savedBranches = replaceBranchMessages(branches, activeBranchId, currentMessages);
      const branch = createChatBranch({
        id: createForkBranchId(branchCounterRef.current++),
        label: makeBranchLabel(savedBranches.length),
        messages: fork.messages,
        sourceMessageId: fork.sourceMessageId,
      });
      const nextBranches = [...savedBranches, branch];
      loadAgentMessages(agent, branch.messages);
      branchesRef.current = nextBranches;
      activeBranchIdRef.current = branch.id;
      setBranches(nextBranches);
      setActiveBranchId(branch.id);
      emitSnapshot(nextBranches, branch.id, branch.messages, false);
      return fork.inputText;
    },
    [activeBranchId, agent, branches, emitSnapshot],
  );

  const observeMessages = useCallback(
    (currentMessages: readonly ForkableMessage[], isRunning: boolean) => {
      if (!didLoadInitialMessagesRef.current) {
        return;
      }
      if (!didObserveInitialMessagesRef.current) {
        if (initialActiveMessageCountRef.current > 0 && currentMessages.length === 0) {
          return;
        }
        didObserveInitialMessagesRef.current = true;
        return;
      }
      const savedBranches = replaceBranchMessages(
        branchesRef.current,
        activeBranchIdRef.current,
        currentMessages,
      );
      branchesRef.current = savedBranches;
      emitSnapshot(savedBranches, activeBranchIdRef.current, currentMessages, isRunning);
    },
    [emitSnapshot],
  );

  const chatView = useCallback(
    (chatProps: CopilotChatViewProps) => (
      <ForkableChatView
        {...chatProps}
        activeBranchId={activeBranchId}
        branches={branches}
        isBranchActionDisabled={agent.isRunning}
        onEditUser={editUser}
        onForkAssistant={forkAssistant}
        onMessagesObserved={observeMessages}
        onSelectBranch={selectBranch}
      />
    ),
    [
      activeBranchId,
      agent.isRunning,
      branches,
      editUser,
      forkAssistant,
      observeMessages,
      selectBranch,
    ],
  );

  return (
    <CopilotChat
      {...props}
      agentId={agentId}
      threadId={getCopilotChatThreadId(activeBranchId)}
      chatView={chatView as CopilotChatProps["chatView"]}
    />
  );
}

function loadAgentMessages(agent: Agent, messages: readonly ForkableMessage[]) {
  agent.setMessages(messages as Parameters<Agent["setMessages"]>[0]);
}

function createForkBranchId(counter: number): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  const suffix = typeof randomUUID === "function"
    ? randomUUID.call(globalThis.crypto).slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `fork-${counter}-${suffix}`;
}
