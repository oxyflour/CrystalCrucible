"use client";

import type { ChatBranch } from "@/lib/copilot-forks";

export function BranchSwitcher({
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
