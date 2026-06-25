type ChildProcessState = {
  killed: boolean;
  exitCode?: number | null;
};

export function isChildAlive(child: ChildProcessState): boolean {
  return child.exitCode == null && !child.killed;
}
