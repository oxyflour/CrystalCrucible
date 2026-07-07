import io
import queue
import threading
import unittest

from cc_supervisor.stdin import start_stdin_reader
from cc_supervisor.watchdog import STDIN_CLOSED, run_watchdog_loop


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


class FakeProcess:
    returncode = None

    def __init__(self) -> None:
        self.terminated = False

    def poll(self):
        return None if not self.terminated else -15


class WatchdogTests(unittest.TestCase):
    def test_idle_process_is_terminated_when_stdin_is_not_fed(self) -> None:
        clock = FakeClock()
        process = FakeProcess()
        keepalives: "queue.Queue[object]" = queue.Queue()
        terminated = []

        code = run_watchdog_loop(
            process,
            keepalives,
            idle_seconds=3,
            check_interval=1,
            monotonic=clock.monotonic,
            sleep=clock.sleep,
            terminate=lambda proc, grace_seconds: terminated.append(proc),
        )

        self.assertEqual(code, 124)
        self.assertEqual(terminated, [process])

    def test_keepalive_delays_idle_termination(self) -> None:
        clock = FakeClock()
        process = FakeProcess()
        keepalives: "queue.Queue[object]" = queue.Queue()
        terminated_at = []

        def sleep(seconds: float) -> None:
            clock.now += seconds
            if clock.now == 2:
                keepalives.put("ping")

        code = run_watchdog_loop(
            process,
            keepalives,
            idle_seconds=3,
            check_interval=1,
            monotonic=clock.monotonic,
            sleep=sleep,
            terminate=lambda proc, grace_seconds: terminated_at.append(clock.now),
        )

        self.assertEqual(code, 124)
        self.assertEqual(terminated_at, [5])

    def test_stdin_eof_terminates_process_without_waiting_for_idle_timeout(self) -> None:
        clock = FakeClock()
        process = FakeProcess()
        keepalives: "queue.Queue[object]" = queue.Queue()
        keepalives.put(STDIN_CLOSED)
        terminated_at = []

        code = run_watchdog_loop(
            process,
            keepalives,
            idle_seconds=900,
            check_interval=1,
            monotonic=clock.monotonic,
            sleep=clock.sleep,
            terminate=lambda proc, grace_seconds: terminated_at.append(clock.now),
        )

        self.assertEqual(code, 124)
        self.assertEqual(terminated_at, [0.0])


class StdinReaderTests(unittest.TestCase):
    def test_reader_forwards_lines_then_closed_marker(self) -> None:
        keepalives: "queue.Queue[object]" = queue.Queue()
        stop_event = threading.Event()

        thread = start_stdin_reader(io.StringIO("ping\n"), keepalives, stop_event)
        thread.join(timeout=1)

        self.assertEqual(keepalives.get_nowait(), "ping\n")
        self.assertIs(keepalives.get_nowait(), STDIN_CLOSED)


if __name__ == "__main__":
    unittest.main()
