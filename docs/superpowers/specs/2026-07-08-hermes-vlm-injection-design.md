# Hermes VLM Injection Design

## Summary

Add a separate VLM configuration path for Hermes startup so the Next manager can read `HERMES_VLM_*` environment variables and inject them into each per-user Hermes home as `auxiliary.vision`.

The design keeps the main chat model and the vision model independent, preserves Hermes provider-specific behavior where possible, and keeps secrets in the session `.env` instead of writing raw API keys into `config.yaml`.

## Confirmed Decisions

- Use independent manager-side environment variables:
  - `HERMES_VLM_PROVIDER`
  - `HERMES_VLM_MODEL`
  - `HERMES_VLM_BASE_URL`
  - `HERMES_VLM_API_KEY`
- Inject VLM config into Hermes `config.yaml` under `auxiliary.vision`.
- Do not mirror old behavior with failure tests.
- Keep the implementation additive and avoid changing existing main-model behavior.

## Goals

- Let Hermes sessions start with both main model config and vision model config.
- Keep VLM config separate from the main `model` section.
- Preserve provider-aware routing for known providers like `deepseek`, `openrouter`, and `openai`.
- Avoid leaking manager-only `HERMES_VLM_*` inputs into the child process environment unintentionally.
- Keep files small and focused.

## Non-Goals

- Supporting every auxiliary task under the same new env scheme.
- Adding UI for editing VLM config.
- Adding new VLM timeout, `extra_body`, or `download_timeout` env variables in this change.
- Refactoring unrelated Hermes startup or attachment behavior.

## Current State

The Next manager currently reads shared main-model settings from `process.env`, normalizes them into `HermesModelConfig`, writes the session `.env`, and updates the user `config.yaml` `model:` section.

There is no equivalent path for Hermes `auxiliary.vision`, so Hermes starts with only the main model injected. The upstream Hermes runtime expects vision overrides under:

```yaml
auxiliary:
  vision:
    provider: ...
    model: ...
    base_url: ...
    api_key: ...
```

Hermes also expands `${ENV_VAR}` references inside `config.yaml`, which allows secrets to stay in `.env` when needed.

## Configuration Contract

### Manager Input

The Next manager should read these optional env vars from its own process environment:

```env
HERMES_VLM_PROVIDER=
HERMES_VLM_MODEL=
HERMES_VLM_BASE_URL=
HERMES_VLM_API_KEY=
```

These are manager inputs, not the canonical child-runtime contract. The manager should translate them into the Hermes session home just like it already does for `HERMES_MODEL_*`.

### Normalized Runtime Shape

Add a dedicated `HermesVisionConfig` runtime type, separate from `HermesModelConfig`.

Recommended shape:

```ts
type HermesVisionConfig = {
  provider?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  env?: Record<string, string>;
};
```

This keeps parsing concerns separate from YAML-writing concerns and makes tests more direct.

## Provider Handling Rules

### Known Providers

For known OpenAI-compatible providers already handled by the main-model path, the manager should preserve provider semantics instead of forcing everything into Hermes `custom` mode.

For initial scope, treat these as known aliases:

- `deepseek`
- `openrouter`
- `openai`

If `HERMES_VLM_PROVIDER` matches one of these and `HERMES_VLM_API_KEY` is set:

- write `auxiliary.vision.provider`
- write `auxiliary.vision.model` when present
- write `auxiliary.vision.base_url` when present
- do not write `auxiliary.vision.api_key`
- inject provider-native credential env vars into the session `.env`

Examples:

- `deepseek` -> `DEEPSEEK_API_KEY`, optional `DEEPSEEK_BASE_URL`
- `openrouter` -> `OPENROUTER_API_KEY`, optional `OPENROUTER_BASE_URL`
- `openai` -> `OPENAI_API_KEY`

This matters because Hermes resolves `auxiliary.<task>` differently when a provider is explicit versus when `base_url + api_key` are both set. Preserving the provider route keeps provider-specific behavior such as OpenRouter handling intact.

### Custom or Unknown Providers

If the manager cannot map the provider to a known env alias set, fall back to a direct custom endpoint contract:

- write `auxiliary.vision.model` when present
- write `auxiliary.vision.base_url` when present
- write `auxiliary.vision.api_key: '${HERMES_VLM_API_KEY}'` when an API key is present
- write `auxiliary.vision.provider` only when it is explicitly meaningful, otherwise omit it
- inject `HERMES_VLM_API_KEY` into the session `.env`

This lets Hermes resolve a direct endpoint without exposing the raw key in `config.yaml`.

### Partial Config

Allow partial, trimmed values:

- model-only overrides are allowed
- provider + api key is allowed
- provider + base URL is allowed
- base URL + api key is allowed

Ignore an orphan `HERMES_VLM_API_KEY` when there is no provider or base URL path that can use it.

## Session Provisioning Changes

Extend the session provisioning path so it writes both:

- main model config via `model:`
- VLM config via `auxiliary.vision:`

The expected order is:

1. parse manager env into `HermesModelConfig`
2. parse manager env into `HermesVisionConfig`
3. provision the session home
4. write session `.env` with managed gateway values, main-model env, and any VLM env aliases
5. write `config.yaml` `model:`
6. write `config.yaml` `auxiliary.vision:`
7. continue writing terminal and MCP sections

If no usable VLM fields are present, do not create or modify `auxiliary.vision`.

## YAML Writing Strategy

Add a dedicated writer for `auxiliary.vision` instead of stuffing the logic into the session provisioner.

Recommended API:

```ts
writeHermesVisionConfig(configPath, visionConfig)
```

Behavior requirements:

- create `auxiliary:` if missing
- create `vision:` if missing
- update only the known `vision` keys being managed by this feature
- preserve unrelated `auxiliary.*` sections such as `compression` or `web_extract`
- preserve unrelated top-level config

Managed keys for this feature:

- `provider`
- `model`
- `base_url`
- `api_key`

## Environment Hygiene

`HERMES_VLM_*` are manager-owned inputs, so they must be treated like other managed Hermes config env vars.

Update the managed env filter so:

- raw `HERMES_VLM_PROVIDER`
- raw `HERMES_VLM_MODEL`
- raw `HERMES_VLM_BASE_URL`
- raw `HERMES_VLM_API_KEY`

do not leak from the Next process into the spawned Hermes child unless the manager explicitly writes the needed value into the session `.env`.

This also ensures stale values are removed from an existing session home when the config changes.

## Testing Ownership

### Env Parsing Tests

Add manager-level tests that verify:

- `HERMES_VLM_*` values are trimmed and normalized
- known providers map to provider-native env aliases
- custom endpoints keep the API key out of raw YAML values

### YAML Writer Tests

Add writer tests that verify:

- `auxiliary.vision` is created when absent
- updating `auxiliary.vision` preserves `auxiliary.web_extract` and other unrelated config
- `${HERMES_VLM_API_KEY}` is written for custom endpoints instead of the raw secret

### Provisioning / Process Manager Tests

Add startup-path tests that verify:

- session `config.yaml` contains both `model:` and `auxiliary.vision:` when configured
- session `.env` contains mapped VLM credentials
- manager-owned `HERMES_VLM_*` env vars do not leak unfiltered into the child process environment
- stale managed VLM env values are removed from reprovisioned homes

## Risks and Mitigations

### Provider Semantics Accidentally Flattened

Risk:
Writing both `base_url` and `api_key` into `auxiliary.vision` for known providers would make Hermes resolve the task as `custom`, bypassing provider-specific behavior.

Mitigation:
For known providers, inject provider-native env vars and omit `auxiliary.vision.api_key`.

### Secret Leakage Into YAML

Risk:
Writing the raw VLM API key into `config.yaml` would diverge from the current session-home secret handling pattern.

Mitigation:
Store secrets in `.env` and write `${HERMES_VLM_API_KEY}` only for custom fallback cases.

### Reprovision Drift

Risk:
Old VLM values may remain in a reused session home after manager config changes.

Mitigation:
Treat all `HERMES_VLM_*` values as managed env keys and update the `auxiliary.vision` writer to overwrite only managed keys deterministically.

## Implementation Notes

- Reuse the existing provider-alias logic pattern from the main-model path instead of inventing a second unrelated mapping style.
- Keep parsing in `manager.ts` or a nearby focused helper, but keep YAML mutation logic in the config writer module.
- Keep public types explicit rather than using ad-hoc object literals through the process manager.
- Prefer extending existing tests over introducing a new broad integration harness.
