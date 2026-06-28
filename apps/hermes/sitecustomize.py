"""Runtime compatibility patches for Hermes Agent on native Windows.

Hermes local terminal/file tools execute through bash. Internally the terminal
environment normalizes `pwd` back to native `C:\\...` paths, but those paths are
not valid `cd` targets inside Git Bash or the WSL bash launcher. Keep native
Python paths unchanged everywhere else and normalize only shell-facing path
arguments.
"""

from __future__ import annotations

import os
import re
import shutil
from typing import Any


_WINDOWS_DRIVE_PATH = re.compile(r"^[A-Za-z]:[\\/]")


def _to_bash_path(value: Any) -> Any:
    if os.name != "nt" or not isinstance(value, str):
        return value
    if not _WINDOWS_DRIVE_PATH.match(value):
        return value
    normalized = value.replace("\\", "/")
    if _uses_wsl_bash():
        drive = normalized[0].lower()
        tail = normalized[2:].lstrip("/")
        return f"/mnt/{drive}/{tail}"
    return normalized


def _uses_wsl_bash() -> bool:
    configured = os.environ.get("HERMES_GIT_BASH_PATH", "")
    if configured and os.path.isfile(configured):
        return False
    bash = shutil.which("bash") or ""
    return "system32" in bash.lower() and bash.lower().endswith("bash.exe")


def _patch_terminal_cwd() -> None:
    try:
        from tools.environments.base import BaseEnvironment
    except Exception:
        return

    original = BaseEnvironment._quote_cwd_for_cd

    def quote_cwd_for_cd(cwd: str) -> str:
        return original(_to_bash_path(cwd))

    BaseEnvironment._quote_cwd_for_cd = staticmethod(quote_cwd_for_cd)


def _patch_file_paths() -> None:
    try:
        from tools.file_operations import ShellFileOperations
    except Exception:
        return

    original = ShellFileOperations._expand_path

    def expand_path(self: ShellFileOperations, path: str) -> str:
        return _to_bash_path(original(self, path))

    ShellFileOperations._expand_path = expand_path


def _install() -> None:
    if os.name != "nt":
        return
    _patch_terminal_cwd()
    _patch_file_paths()


_install()
