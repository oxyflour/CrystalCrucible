from __future__ import annotations

import queue
import time
from typing import Callable

from .process import terminate_process_tree

STDIN_CLOSED = object()


def run_watchdog_loop(
    process,
    keepalives: "queue.Queue[object]",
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
                item = keepalives.get_nowait()
            except queue.Empty:
                break

            if item is STDIN_CLOSED:
                terminate(process, grace_seconds)
                return 124

            last_seen = monotonic()

        if monotonic() - last_seen >= idle_seconds:
            terminate(process, grace_seconds)
            return 124

        sleep(check_interval)
