import { createWriteStream } from "node:fs";
import path from "node:path";

export type HermesSessionLogPaths = {
  stdout: string;
  stderr: string;
};

type LoggableHermesChildProcess = {
  stdout?: NodeJS.ReadableStream | null;
  stderr?: NodeJS.ReadableStream | null;
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
};

export function getSessionLogPaths(homeDir: string): HermesSessionLogPaths {
  const logDir = path.join(homeDir, "logs");
  return {
    stdout: path.join(logDir, "supervisor.stdout.log"),
    stderr: path.join(logDir, "supervisor.stderr.log"),
  };
}

export function attachProcessLogs(
  child: LoggableHermesChildProcess,
  logPaths: HermesSessionLogPaths,
  details: { executable: string; args: string[]; apiKey: string },
): void {
  const stdout = createWriteStream(logPaths.stdout, { flags: "a" });
  const stderr = createWriteStream(logPaths.stderr, { flags: "a" });
  const command = sanitizeCommandForLog(details.executable, details.args, details.apiKey);
  const startedAt = new Date().toISOString();
  let closed = false;

  function closeLogs(stdoutLine?: string, stderrLine?: string) {
    if (closed) {
      return;
    }
    closed = true;
    if (stdoutLine) {
      stdout.write(stdoutLine);
    }
    if (stderrLine) {
      stderr.write(stderrLine);
    }
    stdout.end();
    stderr.end();
  }

  stdout.write(`[${startedAt}] starting supervisor: ${command}\n`);
  child.stdout?.pipe(stdout, { end: false });
  child.stderr?.pipe(stderr, { end: false });
  child.once?.("exit", (code, signal) => {
    const endedAt = new Date().toISOString();
    const line = `[${endedAt}] supervisor exited code=${String(code)} signal=${String(signal)}\n`;
    closeLogs(line, line);
  });
  child.once?.("error", (error) => {
    const endedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    closeLogs(undefined, `[${endedAt}] supervisor spawn error: ${message}\n`);
  });
}

function sanitizeCommandForLog(executable: string, args: string[], apiKey: string): string {
  const sanitized = [executable, ...args].map((part) => part.replaceAll(apiKey, "<redacted>"));
  for (let index = 0; index < sanitized.length - 1; index += 1) {
    if (sanitized[index] === "--api-key") {
      sanitized[index + 1] = "<redacted>";
    }
  }
  return sanitized.map((part) => JSON.stringify(part)).join(" ");
}
