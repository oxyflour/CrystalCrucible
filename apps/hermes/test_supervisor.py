import queue
import unittest

from supervisor import run_watchdog_loop


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


class FakeProcess:
    returncode = None

    def __init__(self):
        self.terminated = False

    def poll(self):
        return None if not self.terminated else -15


class SupervisorTests(unittest.TestCase):
    def test_idle_process_is_terminated_when_stdin_is_not_fed(self):
        clock = FakeClock()
        process = FakeProcess()
        keepalives = queue.Queue()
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

    def test_keepalive_delays_idle_termination(self):
        clock = FakeClock()
        process = FakeProcess()
        keepalives = queue.Queue()
        terminated_at = []

        def sleep(seconds):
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


if __name__ == "__main__":
    unittest.main()
