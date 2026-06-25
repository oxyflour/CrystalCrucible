type HealthSession = {
  host: string;
  port: number;
  apiKey: string;
  slug: string;
};

type ChildFailureEmitter = {
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
};

export async function waitForHermesHealthy(
  session: HealthSession,
  {
    fetch,
    startupTimeoutMs,
    healthPollMs,
  }: {
    fetch: typeof globalThis.fetch;
    startupTimeoutMs: number;
    healthPollMs: number;
  },
): Promise<void> {
  const deadline = Date.now() + startupTimeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://${session.host}:${session.port}/health`, {
        headers: { authorization: `Bearer ${session.apiKey}` },
      });
      if (response.ok) {
        return;
      }
      lastError = new Error(`Hermes health returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(healthPollMs);
  }
  throw new Error(
    `Hermes session '${session.slug}' did not become healthy: ${String(lastError)}`,
  );
}

export function waitForChildFailure(child: ChildFailureEmitter): Promise<never> {
  return new Promise((_, reject) => {
    child.once?.("error", (error) => {
      reject(error instanceof Error ? error : new Error(String(error)));
    });
    child.once?.("exit", (code, signal) => {
      reject(
        new Error(
          `Hermes supervisor exited before health check passed: code=${String(code)} signal=${String(
            signal,
          )}`,
        ),
      );
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
