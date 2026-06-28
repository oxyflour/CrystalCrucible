import { getUnmanagedProcessEnv } from "./process-env";

export type HermesChildProcess = {
  pid?: number;
  stdin?: NodeJS.WritableStream | null;
  stdout?: NodeJS.ReadableStream | null;
  stderr?: NodeJS.ReadableStream | null;
  killed: boolean;
  exitCode?: number | null;
  kill?: (signal?: NodeJS.Signals | number) => boolean;
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
};

export type SpawnLike = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    stdio: ["pipe", "pipe", "pipe"];
  },
) => HermesChildProcess;

export type HermesSupervisorLaunch = {
  child: HermesChildProcess;
  executable: string;
  args: string[];
};

export function launchHermesSupervisor({
  hermesAppDir,
  supervisorPath,
  host,
  idleSeconds,
  pythonCommand,
  command,
  spawn,
  session,
}: {
  hermesAppDir: string;
  supervisorPath: string;
  host: string;
  idleSeconds: number;
  pythonCommand: string[];
  command: string[];
  spawn: SpawnLike;
  session: {
    homeDir: string;
    port: number;
    apiKey: string;
    modelName: string;
    modelEnv?: Record<string, string>;
    provider?: string;
  };
}): HermesSupervisorLaunch {
  const renderedCommand = renderGatewayCommand(command, {
    homeDir: session.homeDir,
    host,
    port: session.port,
    apiKey: session.apiKey,
    modelName: session.modelName,
  });
  const [executable, ...prefixArgs] = pythonCommand;
  const args = [
    ...prefixArgs,
    supervisorPath,
    "--home",
    session.homeDir,
    "--host",
    host,
    "--port",
    String(session.port),
    "--api-key",
    session.apiKey,
    "--model-name",
    session.modelName,
    "--idle-seconds",
    String(idleSeconds),
    "--",
    ...renderedCommand,
  ];

  const child = spawn(executable, args, {
    cwd: hermesAppDir,
    env: {
      ...getUnmanagedProcessEnv(process.env),
      ...session.modelEnv,
      PYTHONPATH: withPythonPath(process.env.PYTHONPATH, hermesAppDir),
      HERMES_GIT_BASH_PATH: defaultGitBashPath(process.env.HERMES_GIT_BASH_PATH),
      HERMES_HOME: session.homeDir,
      API_SERVER_ENABLED: "true",
      API_SERVER_HOST: host,
      API_SERVER_PORT: String(session.port),
      API_SERVER_KEY: session.apiKey,
      API_SERVER_MODEL_NAME: session.modelName,
      GATEWAY_ALLOW_ALL_USERS: process.env.HERMES_GATEWAY_ALLOW_ALL_USERS ?? "true",
      ...(session.provider ? { HERMES_INFERENCE_PROVIDER: session.provider } : {}),
      HERMES_ACCEPT_HOOKS: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  return { child, executable, args };
}

function withPythonPath(existing: string | undefined, entry: string): string {
  return existing ? `${entry}${pathDelimiter()}${existing}` : entry;
}

function pathDelimiter(): string {
  return process.platform === "win32" ? ";" : ":";
}

function defaultGitBashPath(existing: string | undefined): string {
  if (existing) {
    return existing;
  }
  return process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "";
}

function renderGatewayCommand(
  command: string[],
  values: {
    homeDir: string;
    host: string;
    port: number;
    apiKey: string;
    modelName: string;
  },
): string[] {
  return command.map((part) =>
    part
      .replaceAll("{home}", values.homeDir)
      .replaceAll("{host}", values.host)
      .replaceAll("{port}", String(values.port))
      .replaceAll("{apiKey}", values.apiKey)
      .replaceAll("{modelName}", values.modelName),
  );
}
