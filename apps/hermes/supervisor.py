"""Supervise one Hermes gateway API-server process.

The parent process keeps this supervisor alive by writing any line to stdin.
If stdin is quiet for ``--idle-seconds``, the supervisor terminates the Hermes
child process group and exits with code 124.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Iterable

try:
    from cc_supervisor import run_supervisor
except ImportError:
    repo_supervisor_src = Path(__file__).resolve().parents[2] / "packages" / "supervisor" / "src"
    if str(repo_supervisor_src) not in sys.path:
        sys.path.insert(0, str(repo_supervisor_src))
    sys.modules.pop("cc_supervisor", None)
    from cc_supervisor import run_supervisor


DEFAULT_COMMAND = ["uv", "run", "hermes", "gateway", "run", "--replace", "--force", "--accept-hooks"]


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
    *, base_env: dict[str, str], home: Path, host: str, port: int, api_key: str,
    model_name: str, cors_origins: str | None = None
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
    *, home: Path, host: str, port: int, api_key: str, model_name: str,
    cors_origins: str | None = None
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


def parse_args(argv: Iterable[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--api-key", required=True)
    parser.add_argument("--model-name", required=True)
    parser.add_argument("--idle-seconds", type=float, default=120)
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
        home=args.home, host=args.host, port=args.port, api_key=args.api_key,
        model_name=args.model_name, cors_origins=args.cors_origins,
    )
    env = build_child_env(
        base_env=os.environ, home=args.home, host=args.host, port=args.port,
        api_key=args.api_key, model_name=args.model_name, cors_origins=args.cors_origins,
    )
    return run_supervisor(
        command=args.command,
        cwd=args.cwd,
        env=env,
        keepalive_stream=sys.stdin,
        idle_seconds=args.idle_seconds,
        check_interval=args.check_interval,
        grace_seconds=args.grace_seconds,
    )


if __name__ == "__main__":
    raise SystemExit(main())
