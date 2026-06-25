"""Supervise one Hermes gateway API-server process.

The parent process keeps this supervisor alive by writing any line to stdin.
If stdin is quiet for ``--idle-seconds``, the supervisor terminates the Hermes
child process group and exits with code 124.
"""

from __future__ import annotations

import argparse
import os
import queue
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable, Iterable


DEFAULT_COMMAND = [
    "uv",
    "run",
    "hermes",
    "gateway",
    "run",
    "--replace",
    "--force",
    "--accept-hooks",
]


def upsert_env_file(path: Path, values: dict[str, str]) -> None:
    """Create or update a dotenv file while preserving unrelated lines."""
    existing: list[str] = []
    seen: set[str] = set()
    if path.exists():
        existing = path.read_text(encoding="utf-8").splitlines()

    output: list[str] = []
    for line in existing:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            output.append(line)
            continue
        key = line.split("=", 1)[0].strip()
        if key in values:
            output.append(f"{key}={values[key]}")
            seen.add(key)
        else:
            output.append(line)

    for key, value in values.items():
        if key not in seen:
            output.append(f"{key}={value}")

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(output) + "\n", encoding="utf-8")


def build_child_env(
    *,
    base_env: dict[str, str],
    home: Path,
    host: str,
    port: int,
    api_key: str,
    model_name: str,
    cors_origins: str | None = None,
) -> dict[str, str]:
    env = dict(base_env)
    env.update(
        {
            "HERMES_HOME": str(home),
            "API_SERVER_ENABLED": "true",
            "API_SERVER_HOST": host,
            "API_SERVER_PORT": str(port),
            "API_SERVER_KEY": api_key,
            "API_SERVER_MODEL_NAME": model_name,
            "HERMES_ACCEPT_HOOKS": "1",
        }
    )
    if cors_origins:
        env["API_SERVER_CORS_ORIGINS"] = cors_origins
    return env


def write_gateway_env(
    *,
    home: Path,
    host: str,
    port: int,
    api_key: str,
    model_name: str,
    cors_origins: str | None = None,
) -> None:
    values = {
        "API_SERVER_ENABLED": "true",
        "API_SERVER_HOST": host,
        "API_SERVER_PORT": str(port),
        "API_SERVER_KEY": api_key,
        "API_SERVER_MODEL_NAME": model_name,
    }
    if cors_origins:
        values["API_SERVER_CORS_ORIGINS"] = cors_origins
    upsert_env_file(home / ".env", values)


def start_child(command: list[str], cwd: Path, env: dict[str, str]) -> subprocess.Popen:
    kwargs: dict[str, object] = {
        "cwd": str(cwd),
        "env": env,
        "stdin": subprocess.DEVNULL,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(command, **kwargs)


def terminate_process_tree(process: subprocess.Popen, grace_seconds: float = 5.0) -> None:
    if process.poll() is not None:
        return

    if os.name == "nt":
        process.terminate()
        try:
            process.wait(timeout=grace_seconds)
            return
        except subprocess.TimeoutExpired:
            subprocess.run(
                ["taskkill", "/pid", str(process.pid), "/t", "/f"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
            return

    try:
        os.killpg(os.getpgid(process.pid), signal.SIGTERM)
    except ProcessLookupError:
        return
    except Exception:
        process.terminate()

    try:
        process.wait(timeout=grace_seconds)
        return
    except subprocess.TimeoutExpired:
        pass

    try:
        os.killpg(os.getpgid(process.pid), signal.SIGKILL)
    except ProcessLookupError:
        return
    except Exception:
        process.kill()


def start_stdin_reader(
    stream,
    keepalives: "queue.Queue[str]",
    stop_event: threading.Event,
) -> threading.Thread:
    def read_loop() -> None:
        while not stop_event.is_set():
            line = stream.readline()
            if line == "":
                return
            keepalives.put(line)

    thread = threading.Thread(target=read_loop, name="stdin-keepalive-reader", daemon=True)
    thread.start()
    return thread


def run_watchdog_loop(
    process,
    keepalives: "queue.Queue[str]",
    *,
    idle_seconds: float,
    check_interval: float,
    monotonic: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    terminate: Callable[[object, float], None] = terminate_process_tree,
    grace_seconds: float = 5.0,
) -> int:
    last_seen = monotonic()

    while True:
        return_code = process.poll()
        if return_code is not None:
            return int(return_code)

        while True:
            try:
                keepalives.get_nowait()
                last_seen = monotonic()
            except queue.Empty:
                break

        if monotonic() - last_seen >= idle_seconds:
            terminate(process, grace_seconds)
            return 124

        sleep(check_interval)


def parse_args(argv: Iterable[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--api-key", required=True)
    parser.add_argument("--model-name", required=True)
    parser.add_argument("--idle-seconds", type=float, default=900)
    parser.add_argument("--check-interval", type=float, default=1)
    parser.add_argument("--grace-seconds", type=float, default=5)
    parser.add_argument("--cwd", type=Path, default=Path.cwd())
    parser.add_argument("--cors-origins", default=None)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args(list(argv))
    if args.command and args.command[0] == "--":
        args.command = args.command[1:]
    if not args.command:
        args.command = list(DEFAULT_COMMAND)
    return args


def main(argv: Iterable[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    args.home.mkdir(parents=True, exist_ok=True)
    write_gateway_env(
        home=args.home,
        host=args.host,
        port=args.port,
        api_key=args.api_key,
        model_name=args.model_name,
        cors_origins=args.cors_origins,
    )
    env = build_child_env(
        base_env=os.environ,
        home=args.home,
        host=args.host,
        port=args.port,
        api_key=args.api_key,
        model_name=args.model_name,
        cors_origins=args.cors_origins,
    )

    child = start_child(args.command, args.cwd, env)
    keepalives: "queue.Queue[str]" = queue.Queue()
    stop_event = threading.Event()
    start_stdin_reader(sys.stdin, keepalives, stop_event)

    def stop_child(signum, _frame) -> None:
        stop_event.set()
        terminate_process_tree(child, args.grace_seconds)
        raise SystemExit(128 + int(signum))

    signal.signal(signal.SIGTERM, stop_child)
    signal.signal(signal.SIGINT, stop_child)

    try:
        return run_watchdog_loop(
            child,
            keepalives,
            idle_seconds=args.idle_seconds,
            check_interval=args.check_interval,
            grace_seconds=args.grace_seconds,
        )
    finally:
        stop_event.set()


if __name__ == "__main__":
    raise SystemExit(main())
