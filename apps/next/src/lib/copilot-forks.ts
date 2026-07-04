export type ForkableMessage = {
  id: string;
  role: string;
  content?: unknown;
};

export type AssistantFork = {
  sourceMessageId: string;
  messages: ForkableMessage[];
};

export type UserEditFork = AssistantFork & {
  inputText: string;
};

export type ChatBranch = {
  id: string;
  label: string;
  messages: ForkableMessage[];
  sourceMessageId?: string;
  createdAt: number;
};

export const MAIN_BRANCH_ID = "main";

export function createChatBranch({
  id,
  label,
  messages,
  sourceMessageId,
  createdAt = Date.now(),
}: {
  id: string;
  label: string;
  messages: readonly ForkableMessage[];
  sourceMessageId?: string;
  createdAt?: number;
}): ChatBranch {
  return {
    id,
    label,
    messages: cloneMessages(messages),
    sourceMessageId,
    createdAt,
  };
}

export function replaceBranchMessages(
  branches: readonly ChatBranch[],
  branchId: string,
  messages: readonly ForkableMessage[],
): ChatBranch[] {
  return branches.map((branch) => {
    if (branch.id !== branchId) {
      return branch;
    }
    return {
      ...branch,
      messages: cloneMessages(messages),
    };
  });
}

export function createAssistantFork(
  messages: readonly ForkableMessage[],
  sourceMessageId: string,
): AssistantFork | null {
  const sourceIndex = messages.findIndex(
    (message) => message.id === sourceMessageId && message.role === "assistant",
  );
  if (sourceIndex === -1) {
    return null;
  }
  return {
    sourceMessageId,
    messages: cloneMessages(messages.slice(0, sourceIndex + 1)),
  };
}

export function createUserEditFork(
  messages: readonly ForkableMessage[],
  sourceMessageId: string,
): UserEditFork | null {
  const sourceIndex = messages.findIndex(
    (message) => message.id === sourceMessageId && message.role === "user",
  );
  if (sourceIndex === -1) {
    return null;
  }
  return {
    sourceMessageId,
    inputText: extractUserMessageText(messages[sourceIndex]),
    messages: cloneMessages(messages.slice(0, sourceIndex)),
  };
}

export function extractUserMessageText(message: ForkableMessage): string {
  const { content } = message;
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((part) => {
      if (isTextPart(part)) {
        return part.text;
      }
      return "";
    })
    .join("");
}

export function makeBranchLabel(index: number): string {
  return index === 0 ? "Main" : `Fork ${index}`;
}

export function getCopilotChatThreadId(_branchId: string): undefined {
  return undefined;
}

function cloneMessages(messages: readonly ForkableMessage[]): ForkableMessage[] {
  return messages.map((message) => structuredClone(message));
}

function isTextPart(part: unknown): part is { type: "text"; text: string } {
  return (
    typeof part === "object"
    && part !== null
    && "type" in part
    && part.type === "text"
    && "text" in part
    && typeof part.text === "string"
  );
}
