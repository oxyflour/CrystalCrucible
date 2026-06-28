import queue
import unittest
from unittest.mock import patch

import supervisor
from supervisor import parse_args, run_watchdog_loop, terminate_process_tree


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
    def test_cli_defaults_to_two_minute_idle_timeout(self):
        args = parse_args([
            "--home",
            "/tmp/hermes",
            "--port",
            "18765",
            "--api-key",
            "key",
            "--model-name",
            "alice",
        ])

        self.assertEqual(args.idle_seconds, 120)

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

    def test_stdin_eof_terminates_process_without_waiting_for_idle_timeout(self):
        clock = FakeClock()
        process = FakeProcess()
        keepalives = queue.Queue()
        keepalives.put(getattr(supervisor, "STDIN_CLOSED", object()))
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

    def test_windows_termination_kills_process_tree_even_if_direct_child_exits(self):
        class FastExitingProcess:
            pid = 1234

            def poll(self):
                return None

            def terminate(self):
                return None

            def wait(self, timeout):
                return 0

        taskkill_calls = []

        with patch("supervisor.os.name", "nt"), patch(
            "supervisor.subprocess.run",
            side_effect=lambda args, **kwargs: taskkill_calls.append(args),
        ):
            terminate_process_tree(FastExitingProcess())

        self.assertIn(["taskkill", "/pid", "1234", "/t", "/f"], taskkill_calls)


if __name__ == "__main__":
    unittest.main()
