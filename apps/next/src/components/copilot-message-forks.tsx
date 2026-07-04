"use client";

import { useCallback, useRef, useState } from "react";
import type { ComponentProps } from "react";
import {
  CopilotChat,
  CopilotChatAssistantMessage,
  CopilotChatMessageView,
  CopilotChatUserMessage,
  UseAgentUpdate,
  useAgent,
} from "@copilotkit/react-core/v2";
import { GitFork } from "lucide-react";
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
type CopilotMessageViewProps = ComponentProps<typeof CopilotChatMessageView>;
type AssistantMessageProps = ComponentProps<typeof CopilotChatAssistantMessage>;
type UserMessageProps = ComponentProps<typeof CopilotChatUserMessage>;
type Agent = ReturnType<typeof useAgent>["agent"];

export function ForkableCopilotChat({ agentId = "hermes", ...props }: CopilotChatProps) {
  const { agent } = useAgent({
    agentId,
    updates: [UseAgentUpdate.OnRunStatusChanged],
  });
  const [branches, setBranches] = useState<ChatBranch[]>(() => [
    createChatBranch({
      id: MAIN_BRANCH_ID,
      label: makeBranchLabel(0),
      messages: [],
    }),
  ]);
  const [activeBranchId, setActiveBranchId] = useState(MAIN_BRANCH_ID);
  const branchCounterRef = useRef(1);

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
      setBranches(savedBranches);
      setActiveBranchId(branchId);
    },
    [activeBranchId, agent, branches],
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
      loadAgentMessages(agent, branch.messages);
      setBranches([...savedBranches, branch]);
      setActiveBranchId(branch.id);
    },
    [activeBranchId, agent, branches],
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
      loadAgentMessages(agent, branch.messages);
      setBranches([...savedBranches, branch]);
      setActiveBranchId(branch.id);
      return fork.inputText;
    },
    [activeBranchId, agent, branches],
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
        onSelectBranch={selectBranch}
      />
    ),
    [activeBranchId, agent.isRunning, branches, editUser, forkAssistant, selectBranch],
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

function ForkableChatView({
  activeBranchId,
  branches,
  isBranchActionDisabled,
  messages = [],
  onEditUser,
  onForkAssistant,
  onInputChange,
  onSelectBranch,
  ...props
}: CopilotChatViewProps & {
  activeBranchId: string;
  branches: ChatBranch[];
  isBranchActionDisabled: boolean;
  onEditUser: (sourceMessageId: string, messages: readonly ForkableMessage[]) => string | null;
  onForkAssistant: (sourceMessageId: string, messages: readonly ForkableMessage[]) => void;
  onSelectBranch: (branchId: string) => void;
}) {
  const currentMessagesRef = useRef<readonly ForkableMessage[]>(messages as ForkableMessage[]);
  const isBranchActionDisabledRef = useRef(isBranchActionDisabled);
  const onEditUserRef = useRef(onEditUser);
  const onForkAssistantRef = useRef(onForkAssistant);
  const onInputChangeRef = useRef(onInputChange);

  currentMessagesRef.current = messages as ForkableMessage[];
  isBranchActionDisabledRef.current = isBranchActionDisabled;
  onEditUserRef.current = onEditUser;
  onForkAssistantRef.current = onForkAssistant;
  onInputChangeRef.current = onInputChange;

  const assistantMessage = useCallback(
    (messageProps: AssistantMessageProps) => (
      <CopilotChatAssistantMessage
        {...messageProps}
        additionalToolbarItems={
          <>
            {messageProps.additionalToolbarItems}
            <CopilotChatAssistantMessage.ToolbarButton
              aria-label="Fork from this response"
              disabled={isBranchActionDisabledRef.current}
              onClick={() => {
                onForkAssistantRef.current(messageProps.message.id, currentMessagesRef.current);
              }}
              title="Fork from this response"
            >
              <GitFork className="cpk:size-[18px]" />
            </CopilotChatAssistantMessage.ToolbarButton>
          </>
        }
      />
    ),
    [],
  );

  const userMessage = useCallback(
    (messageProps: UserMessageProps) => (
      <CopilotChatUserMessage
        {...messageProps}
        onEditMessage={({ message }) => {
          const inputText = onEditUserRef.current(message.id, currentMessagesRef.current);
          if (inputText !== null) {
            onInputChangeRef.current?.(inputText);
          }
        }}
      />
    ),
    [],
  );

  const messageView = useCallback(
    (messageViewProps: CopilotMessageViewProps) => (
      <CopilotChatMessageView
        {...messageViewProps}
        assistantMessage={assistantMessage as CopilotMessageViewProps["assistantMessage"]}
        userMessage={userMessage as CopilotMessageViewProps["userMessage"]}
      />
    ),
    [assistantMessage, userMessage],
  );

  return (
    <>
      <BranchSwitcher
        activeBranchId={activeBranchId}
        branches={branches}
        disabled={isBranchActionDisabled}
        onSelectBranch={onSelectBranch}
      />
      <CopilotChat.View
        {...props}
        messages={messages}
        onInputChange={onInputChange}
        messageView={messageView as CopilotChatViewProps["messageView"]}
      />
    </>
  );
}

function BranchSwitcher({
  activeBranchId,
  branches,
  disabled,
  onSelectBranch,
}: {
  activeBranchId: string;
  branches: ChatBranch[];
  disabled: boolean;
  onSelectBranch: (branchId: string) => void;
}) {
  if (branches.length <= 1) {
    return null;
  }
  return (
    <div className="branch-switcher" aria-label="Chat branches">
      {branches.map((branch) => (
        <button
          key={branch.id}
          aria-pressed={branch.id === activeBranchId}
          className="branch-switcher__button"
          disabled={disabled}
          onClick={() => onSelectBranch(branch.id)}
          type="button"
        >
          {branch.label}
        </button>
      ))}
    </div>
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
