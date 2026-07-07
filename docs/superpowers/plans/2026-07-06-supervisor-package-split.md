# Supervisor Package Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Hermes's reusable process supervision logic into an independently testable Python package at `packages/supervisor` without changing Hermes runtime behavior.

**Architecture:** Build a standalone `cc-supervisor` distribution whose import module is `cc_supervisor`, keep watchdog/stdin/process helpers internal to the package, and expose one public entrypoint, `run_supervisor()`. Keep `apps/hermes/supervisor.py` as a thin Hermes-specific adapter around that one call so the fixed script path still works for the Next.js process manager.

**Tech Stack:** Python 3.14, uv, uv_build, unittest, pnpm

---

## File Map

- Create: `packages/supervisor/pyproject.toml`, `README.md`, `src/cc_supervisor/{__init__,watchdog,stdin,process}.py`, `tests/{test_watchdog,test_process}.py`, `uv.lock`
- Modify: `apps/hermes/supervisor.py`, `apps/hermes/pyproject.toml`, `apps/hermes/uv.lock`, `package.json`
- Execution preflight: do not implement on `master`; create `codex/supervisor-package-split` first

### Task 1: Create the shared package and move watchdog/stdin coverage

**Files:** Create `packages/supervisor/pyproject.toml`, `README.md`, `src/cc_supervisor/__init__.py`, `src/cc_supervisor/watchdog.py`, `src/cc_supervisor/stdin.py`, `tests/test_watchdog.py`, `uv.lock`
- [ ] **Step 1: Write the failing package scaffold and watchdog tests**

```toml
[project]
name = "cc-supervisor"
version = "0.1.0"
description = "Shared process supervision primitives for CrystalCrucible apps"
readme = "README.md"
requires-python = ">=3.14"
dependencies = []
[build-system]
requires = ["uv_build>=0.11.26,<0.12"]
build-backend = "uv_build"
[tool.uv.build-backend]
module-name = "cc_supervisor"
```

```python
# packages/supervisor/src/cc_supervisor/__init__.py
__all__: list[str] = []
```

```python
import io, queue, threading, unittest
from cc_supervisor import STDIN_CLOSED, run_watchdog_loop, start_stdin_reader
class FakeClock:
    def __init__(self): self.now = 0.0
    def monotonic(self): return self.now
    def sleep(self, seconds): self.now += seconds
class FakeProcess:
    def poll(self): return None
class WatchdogTests(unittest.TestCase):
    def test_idle_process_is_terminated_when_stdin_is_not_fed(self):
        clock, process, keepalives, terminated = FakeClock(), FakeProcess(), queue.Queue(), []
        code = run_watchdog_loop(process, keepalives, idle_seconds=3, check_interval=1, monotonic=clock.monotonic, sleep=clock.sleep, terminate=lambda proc, grace_seconds: terminated.append(proc))
        self.assertEqual(code, 124); self.assertEqual(terminated, [process])
    def test_keepalive_delays_idle_termination(self):
        clock, process, keepalives, terminated_at = FakeClock(), FakeProcess(), queue.Queue(), []
        def sleep(seconds): clock.now += seconds; keepalives.put("ping") if clock.now == 2 else None
        code = run_watchdog_loop(process, keepalives, idle_seconds=3, check_interval=1, monotonic=clock.monotonic, sleep=sleep, terminate=lambda proc, grace_seconds: terminated_at.append(clock.now))
        self.assertEqual(code, 124); self.assertEqual(terminated_at, [5])
    def test_stdin_eof_terminates_process_without_waiting_for_idle_timeout(self):
        clock, process, keepalives, terminated_at = FakeClock(), FakeProcess(), queue.Queue(), []
        keepalives.put(STDIN_CLOSED)
        code = run_watchdog_loop(process, keepalives, idle_seconds=900, check_interval=1, monotonic=clock.monotonic, sleep=clock.sleep, terminate=lambda proc, grace_seconds: terminated_at.append(clock.now))
        self.assertEqual(code, 124); self.assertEqual(terminated_at, [0.0])
class StdinReaderTests(unittest.TestCase):
    def test_reader_forwards_lines_and_closed_marker(self):
        keepalives, stop_event = queue.Queue(), threading.Event()
        thread = start_stdin_reader(io.StringIO("ping\n"), keepalives, stop_event); thread.join(timeout=1)
        self.assertEqual(keepalives.get_nowait(), "ping\n"); self.assertIs(keepalives.get_nowait(), STDIN_CLOSED)
```

- [ ] **Step 2: Run the package tests to verify they fail**

Run: `uv --directory packages/supervisor run python -m unittest discover -s tests -p "test_*.py"`
Expected: FAIL with `ImportError: cannot import name 'STDIN_CLOSED' from 'cc_supervisor'`

- [ ] **Step 3: Implement the shared watchdog/stdin modules**

```markdown
# cc-supervisor
Reusable process supervision primitives shared by CrystalCrucible apps.
```

```python
# packages/supervisor/src/cc_supervisor/watchdog.py
from __future__ import annotations
import queue, time
from typing import Callable
STDIN_CLOSED = object()
def run_watchdog_loop(process, keepalives: "queue.Queue[object]", *, idle_seconds: float, check_interval: float, monotonic: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep, terminate: Callable[[object, float], None], grace_seconds: float = 5.0) -> int:
    last_seen = monotonic()
    while True:
        return_code = process.poll()
        if return_code is not None: return int(return_code)
        while True:
            try:
                item = keepalives.get_nowait()
                if item is STDIN_CLOSED: terminate(process, grace_seconds); return 124
                last_seen = monotonic()
            except queue.Empty: break
        if monotonic() - last_seen >= idle_seconds: terminate(process, grace_seconds); return 124
        sleep(check_interval)
```

```python
# packages/supervisor/src/cc_supervisor/stdin.py
from __future__ import annotations
import threading
from .watchdog import STDIN_CLOSED
def start_stdin_reader(stream, keepalives, stop_event: threading.Event) -> threading.Thread:
    def read_loop() -> None:
        while not stop_event.is_set():
            line = stream.readline()
            if line == "": keepalives.put(STDIN_CLOSED); return
            keepalives.put(line)
    thread = threading.Thread(target=read_loop, name="stdin-keepalive-reader", daemon=True); thread.start(); return thread
```

```python
from .stdin import start_stdin_reader
from .watchdog import STDIN_CLOSED, run_watchdog_loop
__all__ = ["STDIN_CLOSED", "run_watchdog_loop", "start_stdin_reader"]
```

- [ ] **Step 4: Run the package tests to verify they pass and create `uv.lock`**

Run: `uv --directory packages/supervisor run python -m unittest discover -s tests -p "test_*.py"`
Expected: PASS with `Ran 4 tests` and `OK`

- [ ] **Step 5: Commit**

```bash
git add packages/supervisor/README.md packages/supervisor/pyproject.toml packages/supervisor/src/cc_supervisor/__init__.py packages/supervisor/src/cc_supervisor/stdin.py packages/supervisor/src/cc_supervisor/watchdog.py packages/supervisor/tests/test_watchdog.py packages/supervisor/uv.lock
git commit -m "feat: add shared supervisor watchdog package"
```

### Task 2: Add process creation and process-tree termination to the shared package

**Files:** Create `packages/supervisor/src/cc_supervisor/process.py`, `tests/test_process.py`; modify `src/cc_supervisor/__init__.py`
- [ ] **Step 1: Write the failing process tests**

```python
import subprocess, unittest
from pathlib import Path
from unittest.mock import patch
from cc_supervisor import start_child, terminate_process_tree
class StartChildTests(unittest.TestCase):
    @patch("cc_supervisor.process.subprocess.Popen")
    def test_windows_child_uses_new_process_group(self, popen):
        cwd, env = Path("C:/repo"), {"A": "1"}
        with patch("cc_supervisor.process.os.name", "nt"), patch("cc_supervisor.process.subprocess.CREATE_NEW_PROCESS_GROUP", 512, create=True): start_child(["uv", "run"], cwd, env)
        popen.assert_called_once_with(["uv", "run"], cwd=str(cwd), env=env, stdin=subprocess.DEVNULL, creationflags=512)
class TerminateProcessTreeTests(unittest.TestCase):
    def test_windows_termination_kills_process_tree_even_if_direct_child_exits(self):
        class FastExitingProcess:
            pid = 1234
            def poll(self): return None
            def terminate(self): return None
            def wait(self, timeout): return 0
        taskkill_calls = []
        with patch("cc_supervisor.process.os.name", "nt"), patch("cc_supervisor.process.subprocess.run", side_effect=lambda args, **kwargs: taskkill_calls.append(args)): terminate_process_tree(FastExitingProcess())
        self.assertIn(["taskkill", "/pid", "1234", "/t", "/f"], taskkill_calls)
```

- [ ] **Step 2: Run the package tests to verify they fail**

Run: `uv --directory packages/supervisor run python -m unittest discover -s tests -p "test_*.py"`
Expected: FAIL with `ImportError: cannot import name 'start_child' from 'cc_supervisor'`

- [ ] **Step 3: Implement the shared process module and export it**

```python
# packages/supervisor/src/cc_supervisor/process.py
from __future__ import annotations
import os, signal, subprocess
from pathlib import Path
def start_child(command: list[str], cwd: Path, env: dict[str, str]) -> subprocess.Popen:
    kwargs: dict[str, object] = {"cwd": str(cwd), "env": env, "stdin": subprocess.DEVNULL}
    if os.name == "nt": kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else: kwargs["start_new_session"] = True
    return subprocess.Popen(command, **kwargs)
def terminate_process_tree(process: subprocess.Popen, grace_seconds: float = 5.0) -> None:
    if process.poll() is not None: return
    if os.name == "nt":
        subprocess.run(["taskkill", "/pid", str(process.pid), "/t", "/f"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        try: process.wait(timeout=grace_seconds)
        except subprocess.TimeoutExpired: pass
        return
    try: os.killpg(os.getpgid(process.pid), signal.SIGTERM)
    except ProcessLookupError: return
    except Exception: process.terminate()
    try: process.wait(timeout=grace_seconds); return
    except subprocess.TimeoutExpired: pass
    try: os.killpg(os.getpgid(process.pid), signal.SIGKILL)
    except ProcessLookupError: return
    except Exception: process.kill()
```

```python
from .process import start_child, terminate_process_tree
from .stdin import start_stdin_reader
from .watchdog import STDIN_CLOSED, run_watchdog_loop
__all__ = ["STDIN_CLOSED", "run_watchdog_loop", "start_child", "start_stdin_reader", "terminate_process_tree"]
```

- [ ] **Step 4: Run the full package tests to verify they pass**

Run: `uv --directory packages/supervisor run python -m unittest discover -s tests -p "test_*.py"`
Expected: PASS with `Ran 6 tests` and `OK`

- [ ] **Step 5: Commit**

```bash
git add packages/supervisor/src/cc_supervisor/__init__.py packages/supervisor/src/cc_supervisor/process.py packages/supervisor/tests/test_process.py packages/supervisor/uv.lock
git commit -m "feat: add shared supervisor process helpers"
```

### Task 3: Switch Hermes to `cc_supervisor` and wire repo-level verification

**Files:** Modify `apps/hermes/supervisor.py`, `apps/hermes/pyproject.toml`, `apps/hermes/uv.lock`, `package.json`
- [ ] **Step 1: Update Hermes imports so the missing package fails loudly**

```python
# apps/hermes/supervisor.py
from cc_supervisor import run_watchdog_loop, start_child, start_stdin_reader, terminate_process_tree
# delete local definitions of start_child, terminate_process_tree, start_stdin_reader, run_watchdog_loop
# keep DEFAULT_COMMAND, upsert_env_file, build_child_env, write_gateway_env, parse_args, and main
```

- [ ] **Step 2: Verify a direct Hermes import fails before dependency wiring**

Run: `uv --directory apps/hermes run python -c "import supervisor"`
Expected: FAIL with `ModuleNotFoundError: No module named 'cc_supervisor'`

- [ ] **Step 3: Add the local dependency, finish slimming the Hermes entrypoint, and update the root test script**

```toml
[project]
name = "hermes"
version = "0.1.0"
description = "Add your description here"
readme = "README.md"
requires-python = ">=3.14"
dependencies = ["cc-supervisor", "hermes-agent[web]>=0.17.0", "mcp>=1.28.1"]
[tool.uv]
package = false
[tool.uv.sources]
cc-supervisor = { path = "../../packages/supervisor" }
[dependency-groups]
dev = []
[tool.pytest.ini_options]
pythonpath = ["."]
```

```python
# apps/hermes/supervisor.py main body checks
child = start_child(args.command, args.cwd, env)
keepalives: "queue.Queue[object]" = queue.Queue()
stop_event = threading.Event()
start_stdin_reader(sys.stdin, keepalives, stop_event)
...
return run_watchdog_loop(child, keepalives, idle_seconds=args.idle_seconds, check_interval=args.check_interval, terminate=terminate_process_tree, grace_seconds=args.grace_seconds)
```

```json
"scripts": {
  "dev": "pnpm --filter @crystal-crucible/next dev",
  "test": "pnpm --filter @crystal-crucible/next test && uv --directory packages/supervisor run python -m unittest discover -s tests -p \"test_*.py\""
}
```

Run after editing metadata: `uv --directory apps/hermes lock`
Expected: `apps/hermes/uv.lock` updated to include local `cc-supervisor`

- [ ] **Step 4: Run the repo verification to confirm the split works end-to-end**

Run: `pnpm test`
Expected: PASS for Next.js tests and `packages/supervisor` tests

- [ ] **Step 5: Commit**

```bash
git add apps/hermes/pyproject.toml apps/hermes/supervisor.py apps/hermes/uv.lock package.json
git commit -m "refactor: split hermes supervisor into shared package"
```
