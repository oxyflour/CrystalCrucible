import {
  MAIN_BRANCH_ID,
  createChatBranch as createForkChatBranch,
  makeBranchLabel,
  replaceBranchMessages,
  type ChatBranch,
  type ForkableMessage,
} from "./copilot-forks";

export { MAIN_BRANCH_ID };
export const createChatBranch = createForkChatBranch;

export type ChatSessionMessage = Omit<ForkableMessage, "content"> & {
  content?: any;
};

export type ChatSessionBranch = Omit<ChatBranch, "messages"> & {
  messages: ChatSessionMessage[];
};

export type ChatSessionSnapshot = {
  version: 1;
  activeBranchId: string;
  branchCounter: number;
  branches: ChatSessionBranch[];
  updatedAt: string;
};

export function createDefaultChatSessionSnapshot(
  updatedAt = new Date().toISOString(),
): ChatSessionSnapshot {
  return {
    version: 1,
    activeBranchId: MAIN_BRANCH_ID,
    branchCounter: 1,
    updatedAt,
    branches: [
      {
        id: MAIN_BRANCH_ID,
        label: "Main",
        messages: [],
        createdAt: 0,
      },
    ],
  };
}

export function normalizeChatSessionSnapshot(value: unknown): ChatSessionSnapshot {
  const fallback = createDefaultChatSessionSnapshot();
  if (!isRecord(value) || value.version !== 1) {
    return fallback;
  }

  const inputBranches = Array.isArray(value.branches) ? value.branches : [];
  const branches = normalizeBranches(inputBranches);
  const activeBranchId =
    typeof value.activeBranchId === "string"
    && branches.some((branch) => branch.id === value.activeBranchId)
      ? value.activeBranchId
      : MAIN_BRANCH_ID;
  const branchCounter =
    Number.isInteger(value.branchCounter) && Number(value.branchCounter) > 0
      ? Number(value.branchCounter)
      : branches.length;

  return {
    version: 1,
    activeBranchId,
    branchCounter: Math.max(branchCounter, branches.length, 1),
    branches,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : fallback.updatedAt,
  };
}

export function withStableActiveBranchMessages(
  snapshot: ChatSessionSnapshot,
  activeBranchId: string,
  messages: readonly ForkableMessage[],
  isRunning: boolean,
): ChatSessionSnapshot {
  const normalized = normalizeChatSessionSnapshot(snapshot);
  const branchId = normalized.branches.some((branch) => branch.id === activeBranchId)
    ? activeBranchId
    : normalized.activeBranchId;
  const branches = replaceBranchMessages(
    normalized.branches,
    branchId,
    stableMessages(messages, isRunning),
  ) as ChatSessionBranch[];

  return {
    ...normalized,
    activeBranchId: branchId,
    branches,
  };
}

export function sanitizeChatSessionSnapshotForPersistence(
  snapshot: ChatSessionSnapshot,
): ChatSessionSnapshot {
  const normalized = normalizeChatSessionSnapshot(snapshot);
  return {
    ...normalized,
    branches: normalized.branches.map((branch) => ({
      ...branch,
      messages: branch.messages.map(sanitizeMessageForPersistence),
    })),
  };
}

function normalizeBranches(values: unknown[]): ChatSessionBranch[] {
  const branches = values
    .filter(isRecord)
    .map((branch, index) => normalizeBranch(branch, index))
    .filter((branch): branch is ChatSessionBranch => branch !== null);
  if (!branches.some((branch) => branch.id === MAIN_BRANCH_ID)) {
    branches.unshift({
      id: MAIN_BRANCH_ID,
      label: "Main",
      messages: [],
      createdAt: 0,
    });
  }
  return branches;
}

function normalizeBranch(value: Record<string, unknown>, index: number): ChatSessionBranch | null {
  if (typeof value.id !== "string" || !value.id.trim()) {
    return null;
  }

  return {
    id: value.id.trim(),
    label: typeof value.label === "string" && value.label.trim()
      ? value.label.trim()
      : makeBranchLabel(value.id === MAIN_BRANCH_ID ? 0 : index + 1),
    messages: Array.isArray(value.messages)
      ? value.messages.filter(isMessage).map(cloneMessage)
      : [],
    sourceMessageId: typeof value.sourceMessageId === "string" ? value.sourceMessageId : undefined,
    createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : 0,
  };
}

function stableMessages(messages: readonly ForkableMessage[], isRunning: boolean) {
  if (!isRunning) {
    return messages.map(cloneMessage);
  }

  const lastUserIndex = findLastIndex(messages, (message) => message.role === "user");
  return lastUserIndex === -1 ? [] : messages.slice(0, lastUserIndex + 1).map(cloneMessage);
}

function sanitizeMessageForPersistence(message: ChatSessionMessage): ChatSessionMessage {
  if (!Array.isArray(message.content)) {
    return cloneMessage(message);
  }
  return {
    ...cloneMessage(message),
    content: message.content.map(sanitizeContentPartForPersistence),
  };
}

function sanitizeContentPartForPersistence(part: unknown): unknown {
  if (!isRecord(part) || !isRecord(part.source) || part.source.type !== "data") {
    return clone(part);
  }
  const metadata = readAttachmentMetadata(part, part.source);
  if (!metadata?.attachmentId) {
    return clone(part);
  }

  return {
    ...clone(part),
    source: {
      type: "attachment",
      attachmentId: metadata.attachmentId,
      filename: metadata.filename,
      mimeType: metadata.originalMimeType ?? readString(part.source.mimeType),
    },
    metadata,
  };
}

function readAttachmentMetadata(
  part: Record<string, unknown>,
  source: Record<string, unknown>,
): { attachmentId: string; filename?: string; originalMimeType?: string } | null {
  const metadata = {
    ...(isRecord(source.metadata) ? source.metadata : {}),
    ...(isRecord(part.metadata) ? part.metadata : {}),
  };
  const attachmentId = readString(metadata.attachmentId);
  if (!attachmentId) {
    return null;
  }
  return {
    attachmentId,
    filename: readString(metadata.filename),
    originalMimeType: readString(metadata.originalMimeType) ?? readString(source.mimeType),
  };
}

function isMessage(value: unknown): value is ChatSessionMessage {
  return isRecord(value) && typeof value.id === "string" && typeof value.role === "string";
}

function cloneMessage<T extends ForkableMessage>(message: T): T {
  return clone(message);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function findLastIndex<T>(values: readonly T[], predicate: (value: T) => boolean): number {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (predicate(values[index])) {
      return index;
    }
  }
  return -1;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
