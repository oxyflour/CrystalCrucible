# Hermes Manager

This app runs one Hermes gateway process per browser user id and exposes it through
CopilotKit. It uses `hermes gateway run` because Hermes' OpenAI-compatible agent API
is served by the gateway API server, not by `hermes proxy start`.

## Runtime

- `POST /api/hermes/session` starts or reuses a user's Hermes supervisor.
- `GET /api/hermes/session` returns safe session metadata.
- `/api/copilotkit/...` routes CopilotKit traffic to that user's Hermes `/v1` API.
- `apps/hermes/supervisor.py` launches Hermes, watches stdin keepalives, and terminates
  the child process tree after `HERMES_IDLE_SECONDS`.
- The Next manager starts the supervisor with `uv run python` by default, from
  `HERMES_APP_DIR`. Override `HERMES_SUPERVISOR_COMMAND_JSON` when the host or
  container image should use a different Python command.

Each session gets its own home directory under `HERMES_MANAGER_DATA_DIR`; that home
contains the gateway `.env` with `API_SERVER_ENABLED`, port, model name, API key,
and the shared provider keys copied from the Next process. The manager also writes
the shared Hermes model settings to that user's `config.yaml`.
Supervisor and Hermes output is written under the same home:

- `logs/supervisor.stdout.log`
- `logs/supervisor.stderr.log`

## Configuration

Set the model provider once in the Next environment. The manager applies it to every
new per-user Hermes home. DeepSeek is just an example provider:

```env
HERMES_MODEL=deepseek-chat
HERMES_MODEL_PROVIDER=deepseek
HERMES_MODEL_BASE_URL=https://api.deepseek.com
HERMES_MODEL_API_KEY=...
```

For a generic OpenAI-compatible endpoint, keep the public config generic and choose
the provider env key Hermes should receive:

```env
HERMES_MODEL=my-model
HERMES_MODEL_PROVIDER=custom
HERMES_MODEL_BASE_URL=https://openai-compatible.example/v1
HERMES_MODEL_API_KEY=...
HERMES_PROVIDER_ENV_KEYS=OPENAI_API_KEY
```

For a containerized Hermes process, replace the command with a JSON array and use placeholders:

```env
HERMES_GATEWAY_COMMAND_JSON=["docker","run","--rm","-i","-p","127.0.0.1:{port}:{port}","-v","{home}:/home/hermes","-e","HERMES_HOME=/home/hermes","-e","API_SERVER_ENABLED=true","-e","API_SERVER_HOST=0.0.0.0","-e","API_SERVER_PORT={port}","-e","API_SERVER_KEY={apiKey}","hermes-image","hermes","gateway","run","--replace","--force","--accept-hooks"]
```
