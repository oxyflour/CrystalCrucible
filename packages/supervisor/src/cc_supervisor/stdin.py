from __future__ import annotations

import threading

from .watchdog import STDIN_CLOSED


def start_stdin_reader(
    stream,
    keepalives,
    stop_event: threading.Event,
) -> threading.Thread:
    def read_loop() -> None:
        while not stop_event.is_set():
            line = stream.readline()
            if line == "":
                keepalives.put(STDIN_CLOSED)
                return
            keepalives.put(line)

    thread = threading.Thread(
        target=read_loop,
        name="stdin-keepalive-reader",
        daemon=True,
    )
    thread.start()
    return thread
