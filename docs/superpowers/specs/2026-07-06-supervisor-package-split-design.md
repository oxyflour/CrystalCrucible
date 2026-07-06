# Supervisor Package Split Design

## Summary

Extract Hermes supervisor's reusable process supervision primitives into a standalone Python package at `packages/supervisor`, while keeping Hermes-specific CLI parsing, gateway env file writing, and child env assembly inside `apps/hermes`.

The result should let other apps import the same watchdog utilities directly, let the supervisor package run its own tests independently, and keep the current Hermes runtime behavior unchanged.

## Confirmed Decisions

- Use a standalone Python package at `packages/supervisor`.
- Do not add a package-level CLI.
- Other apps should import library APIs directly from the package.
- Keep Hermes-specific argument parsing and gateway env handling in `apps/hermes/supervisor.py`.
- Move only the reusable supervisor foundation into the shared package.
- Split tests by ownership instead of keeping one mixed Hermes test file.
- Do not add failure tests for old behavior that is being replaced.

## Goals

- Separate reusable process supervision logic from Hermes-specific bootstrapping.
- Make the shared supervisor logic independently testable.
- Keep Hermes runtime behavior stable during the split.
- Keep files small and responsibility-focused.

## Non-Goals

- Introducing a generic supervisor CLI.
- Redesigning the watchdog lifecycle around new abstractions.
- Changing Hermes command defaults, idle timeout semantics, or env file format.
- Refactoring unrelated Hermes startup code.

## Current State

`apps/hermes/supervisor.py` currently mixes three responsibilities:

- Hermes gateway configuration and `.env` writing
- shared process supervision behavior
- CLI entrypoint wiring

`apps/hermes/test_supervisor.py` also mixes Hermes-specific assertions with reusable watchdog and process-tree behavior tests.

The repository does not yet have an existing shared Python package under `packages/`, so this split needs to establish that pattern without forcing broader repo restructuring.

## Proposed Package Boundary

### Shared Package: `packages/supervisor`

The package owns reusable process supervision primitives only:

- `STDIN_CLOSED`
- `start_child()`
- `terminate_process_tree()`
- `start_stdin_reader()`
- `run_watchdog_loop()`

These APIs must remain Hermes-agnostic. They should not know about Hermes env vars, `.env` files, command defaults, or argument parsing.

### Hermes App: `apps/hermes/supervisor.py`

Hermes keeps ownership of:

- `DEFAULT_COMMAND`
- `upsert_env_file()`
- `build_child_env()`
- `write_gateway_env()`
- `parse_args()`
- `main()`

This keeps Hermes as a thin adapter that prepares config, then delegates supervision mechanics to the shared package.

## Proposed File Structure

```text
packages/supervisor/
  pyproject.toml
  README.md
  src/
    supervisor/
      __init__.py
      process.py
      stdin.py
      watchdog.py
  tests/
    test_process.py
    test_watchdog.py
```

### File Responsibilities

- `src/supervisor/process.py`
  - child process creation
  - Windows and POSIX process tree termination

- `src/supervisor/stdin.py`
  - background stdin keepalive reader

- `src/supervisor/watchdog.py`
  - idle timeout loop
  - stdin EOF handling
  - watchdog return code behavior

- `src/supervisor/__init__.py`
  - re-export the package's public API for simple imports

This layout keeps each file focused and below the repo's preferred size ceiling.

## Runtime Flow After Split

The runtime sequence stays the same:

1. Hermes parses CLI arguments.
2. Hermes ensures `--home` exists.
3. Hermes writes gateway config into `.env`.
4. Hermes builds the child process environment.
5. Hermes calls shared package APIs to:
   - start the child
   - start the stdin keepalive reader
   - run the watchdog loop
   - terminate the child tree on timeout or signal

The shared package handles supervision mechanics only. Hermes remains the owner of all gateway-specific meaning.

## Import and Dependency Strategy

`packages/supervisor` should be a normal Python package with its own `pyproject.toml` and test configuration.

`apps/hermes` should depend on it as a local path dependency so Hermes imports the installed package instead of reaching into repo-relative source files directly. This preserves a clean package boundary and allows the shared package to be tested in isolation.

The repository root test flow should run both:

- supervisor package tests
- Hermes app tests

That keeps the shared package independently verifiable while preserving coverage for Hermes adapter logic.

## Testing Ownership

### Tests Moving to `packages/supervisor`

Move the existing reusable behavior coverage into package tests:

- idle timeout terminates the child
- keepalive input resets the idle timer
- stdin EOF terminates immediately
- Windows termination uses `taskkill` on the child tree

These tests should be split by responsibility between `test_watchdog.py` and `test_process.py`.

### Tests Staying in `apps/hermes`

Keep Hermes-specific tests in the app:

- CLI default idle timeout from `parse_args()`
- any future `.env` writing or Hermes env assembly coverage

This prevents the shared package from inheriting Hermes-specific assertions.

## Packaging and Tooling Changes

### `packages/supervisor`

- add `pyproject.toml`
- configure the package from `src/`
- add a package-local test command

### `apps/hermes`

- add the local supervisor package dependency
- update imports in `supervisor.py`
- keep Hermes test configuration focused on Hermes-owned modules

### Repository Root

- update the root test script so shared package tests run explicitly before Hermes tests

This keeps verification simple and makes ownership visible in CI and local workflows.

## Error Handling and Behavior Guarantees

This split should preserve current behavior:

- timeout returns exit code `124`
- stdin EOF returns exit code `124`
- Windows termination still uses `taskkill`
- POSIX termination still attempts graceful stop before kill
- signal handlers in Hermes still terminate the child tree through the shared API

The split is structural, not behavioral. Any behavior change should be handled as a separate feature.

## Risks and Mitigations

### Local Dependency Resolution

Risk:
Hermes may fail to import the local package if the dependency is not declared correctly.

Mitigation:
Use a real local package dependency and verify both the package test command and Hermes tests from their normal entrypoints.

### Test Coverage Gaps During Migration

Risk:
Moving tests may accidentally drop coverage for either the shared package or Hermes adapter.

Mitigation:
Move existing reusable tests with minimal logic changes and leave Hermes-specific assertions in place instead of rewriting the test suite wholesale.

### Boundary Creep

Risk:
Hermes-specific helpers may leak into the shared package during extraction.

Mitigation:
Treat any logic that references Hermes env vars, command defaults, or gateway configuration as app-owned and keep it in `apps/hermes`.

## Implementation Notes

- Prefer moving existing functions with minimal signature churn.
- Keep public names stable where possible so Hermes changes stay small.
- Avoid introducing a new `Supervisor` class for this split.
- Keep the package import surface explicit and small.
- Follow existing runtime semantics first, and defer cleanup to separate follow-up work.
