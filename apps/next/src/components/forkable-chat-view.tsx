"use client";

import { useCallback, useEffect, useRef } from "react";
import type { ComponentProps } from "react";
import {
  CopilotChat,
  CopilotChatAssistantMessage,
  CopilotChatMessageView,
  CopilotChatUserMessage,
} from "@copilotkit/react-core/v2";
import { GitFork } from "lucide-react";
import { BranchSwitcher } from "@/components/chat-branch-switcher";
import type { ChatBranch, ForkableMessage } from "@/lib/copilot-forks";

type CopilotChatViewProps = ComponentProps<typeof CopilotChat.View>;
type CopilotMessageViewProps = ComponentProps<typeof CopilotChatMessageView>;
type AssistantMessageProps = ComponentProps<typeof CopilotChatAssistantMessage>;
type UserMessageProps = ComponentProps<typeof CopilotChatUserMessage>;

export function ForkableChatView({
  activeBranchId,
  branches,
  isBranchActionDisabled,
  messages = [],
  onEditUser,
  onForkAssistant,
  onInputChange,
  onMessagesObserved,
  onSelectBranch,
  ...props
}: CopilotChatViewProps & {
  activeBranchId: string;
  branches: ChatBranch[];
  isBranchActionDisabled: boolean;
  onEditUser: (sourceMessageId: string, messages: readonly ForkableMessage[]) => string | null;
  onForkAssistant: (sourceMessageId: string, messages: readonly ForkableMessage[]) => void;
  onMessagesObserved: (messages: readonly ForkableMessage[], isRunning: boolean) => void;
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

  useEffect(() => {
    onMessagesObserved(messages as ForkableMessage[], isBranchActionDisabled);
  }, [isBranchActionDisabled, messages, onMessagesObserved]);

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
