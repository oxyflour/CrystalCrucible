from __future__ import annotations

import queue
import signal
import threading
from pathlib import Path

from .process import start_child, terminate_process_tree
from .stdin import start_stdin_reader
from .watchdog import run_watchdog_loop


def run_supervisor(
    *,
    command: list[str],
    cwd: Path,
    env: dict[str, str],
    keepalive_stream,
    idle_seconds: float,
    check_interval: float,
    grace_seconds: float = 5.0,
) -> int:
    child = start_child(command, cwd, env)
    keepalives: "queue.Queue[object]" = queue.Queue()
    stop_event = threading.Event()
    start_stdin_reader(keepalive_stream, keepalives, stop_event)

    def stop_child(signum, _frame) -> None:
        stop_event.set()
        terminate_process_tree(child, grace_seconds)
        raise SystemExit(128 + int(signum))

    signal.signal(signal.SIGTERM, stop_child)
    signal.signal(signal.SIGINT, stop_child)

    try:
        return run_watchdog_loop(
            child,
            keepalives,
            idle_seconds=idle_seconds,
            check_interval=check_interval,
            terminate=terminate_process_tree,
            grace_seconds=grace_seconds,
        )
    finally:
        stop_event.set()
