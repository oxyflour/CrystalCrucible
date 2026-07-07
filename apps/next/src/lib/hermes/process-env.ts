import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export async function writeHermesEnvFile(
  envPath: string,
  values: Record<string, string>,
): Promise<void> {
  const existing = await readOptional(envPath);
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const line of existing.split(/\r?\n/)) {
    if (!line) {
      continue;
    }
    const index = line.indexOf("=");
    if (line.trim().startsWith("#") || index === -1) {
      lines.push(line);
      continue;
    }
    const key = line.slice(0, index).trim();
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      lines.push(`${key}=${values[key]}`);
      seen.add(key);
    } else if (MANAGED_HERMES_ENV_KEYS.has(key)) {
      continue;
    } else {
      lines.push(line);
    }
  }

  for (const [key, value] of Object.entries(values)) {
    if (!seen.has(key)) {
      lines.push(`${key}=${value}`);
    }
  }

  await mkdir(path.dirname(envPath), { recursive: true });
  await writeFile(envPath, `${lines.join("\n")}\n`, "utf8");
}

const MANAGED_HERMES_ENV_KEYS = new Set([
  "API_SERVER_ENABLED",
  "API_SERVER_HOST",
  "API_SERVER_PORT",
  "API_SERVER_KEY",
  "API_SERVER_MODEL_NAME",
  "API_SERVER_CORS_ORIGINS",
  "GATEWAY_ALLOW_ALL_USERS",
  "HERMES_INFERENCE_PROVIDER",
  "HERMES_MODEL",
  "HERMES_DEFAULT_MODEL",
  "HERMES_MODEL_PROVIDER",
  "HERMES_MODEL_BASE_URL",
  "HERMES_MODEL_API_KEY",
  "HERMES_VLM_PROVIDER",
  "HERMES_VLM_MODEL",
  "HERMES_VLM_BASE_URL",
  "HERMES_VLM_API_KEY",
  "HERMES_PROVIDER_ENV_KEYS",
  "OPENAI_API_KEY",
  "OPENAI_API_BASE",
  "OPENAI_BASE_URL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_BASE_URL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "XAI_API_KEY",
  "XAI_BASE_URL",
  "ZAI_API_KEY",
  "GLM_BASE_URL",
  "KIMI_API_KEY",
  "KIMI_BASE_URL",
  "MOONSHOT_API_KEY",
  "MINIMAX_API_KEY",
  "MINIMAX_BASE_URL",
  "DASHSCOPE_API_KEY",
  "DASHSCOPE_BASE_URL",
  "GOOGLE_API_KEY",
  "GEMINI_API_KEY",
  "AZURE_OPENAI_API_KEY",
  "AZURE_OPENAI_ENDPOINT",
  "AZURE_OPENAI_API_VERSION",
]);

export function getUnmanagedProcessEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const values = {} as NodeJS.ProcessEnv;
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !MANAGED_HERMES_ENV_KEYS.has(key)) {
      values[key] = value;
    }
  }
  return values;
}

async function readOptional(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "";
    }
    throw error;
  }
}
