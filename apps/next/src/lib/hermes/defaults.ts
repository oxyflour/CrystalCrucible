export const DEFAULT_IDLE_SECONDS = 15 * 60;

export const DEFAULT_GATEWAY_COMMAND = [
  "uv",
  "run",
  "hermes",
  "gateway",
  "run",
  "--replace",
  "--force",
  "--accept-hooks",
];

export function defaultPythonCommand(): string[] {
  return process.env.PYTHON ? [process.env.PYTHON] : ["uv", "run", "python"];
}
