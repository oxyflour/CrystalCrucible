import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from cc_supervisor.process import start_child, terminate_process_tree


class StartChildTests(unittest.TestCase):
    @patch("cc_supervisor.process.subprocess.Popen")
    def test_windows_child_uses_new_process_group(self, popen) -> None:
        cwd = Path("C:/repo")
        env = {"A": "1"}

        with patch("cc_supervisor.process.os.name", "nt"), patch(
            "cc_supervisor.process.subprocess.CREATE_NEW_PROCESS_GROUP",
            512,
            create=True,
        ):
            start_child(["uv", "run"], cwd, env)

        popen.assert_called_once_with(
            ["uv", "run"],
            cwd=str(cwd),
            env=env,
            stdin=subprocess.DEVNULL,
            creationflags=512,
        )


class TerminateProcessTreeTests(unittest.TestCase):
    def test_windows_termination_kills_process_tree_even_if_direct_child_exits(self) -> None:
        class FastExitingProcess:
            pid = 1234

            def poll(self):
                return None

            def terminate(self):
                return None

            def wait(self, timeout):
                return 0

        taskkill_calls = []

        with patch("cc_supervisor.process.os.name", "nt"), patch(
            "cc_supervisor.process.subprocess.run",
            side_effect=lambda args, **kwargs: taskkill_calls.append(args),
        ):
            terminate_process_tree(FastExitingProcess())

        self.assertIn(["taskkill", "/pid", "1234", "/t", "/f"], taskkill_calls)


if __name__ == "__main__":
    unittest.main()
