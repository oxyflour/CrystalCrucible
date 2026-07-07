import io
import unittest
from pathlib import Path
from unittest.mock import patch

import cc_supervisor
from cc_supervisor import run_supervisor


class PublicApiTests(unittest.TestCase):
    def test_package_exports_only_run_supervisor(self) -> None:
        self.assertEqual(cc_supervisor.__all__, ["run_supervisor"])

    @patch("cc_supervisor.runner.signal.signal")
    @patch("cc_supervisor.runner.run_watchdog_loop", return_value=124)
    @patch("cc_supervisor.runner.start_stdin_reader")
    @patch("cc_supervisor.runner.start_child")
    def test_run_supervisor_uses_internal_helpers(
        self,
        start_child_mock,
        start_stdin_reader_mock,
        run_watchdog_loop_mock,
        signal_mock,
    ) -> None:
        process = object()
        start_child_mock.return_value = process

        result = run_supervisor(
            command=["uv", "run"],
            cwd=Path("C:/repo"),
            env={"A": "1"},
            keepalive_stream=io.StringIO(""),
            idle_seconds=120,
            check_interval=1,
            grace_seconds=5,
        )

        self.assertEqual(result, 124)
        start_child_mock.assert_called_once_with(
            ["uv", "run"],
            Path("C:/repo"),
            {"A": "1"},
        )
        start_stdin_reader_mock.assert_called_once()
        run_watchdog_loop_mock.assert_called_once()
        self.assertEqual(signal_mock.call_count, 2)


if __name__ == "__main__":
    unittest.main()
