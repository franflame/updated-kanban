#!/usr/bin/env python3
import json
import subprocess
import sys
from pathlib import Path


def output(value):
    print(json.dumps(value))


try:
    payload = json.load(sys.stdin)
except json.JSONDecodeError:
    output({})
    raise SystemExit(0)

if payload.get("stop_hook_active"):
    output({})
    raise SystemExit(0)

root_result = subprocess.run(
    ["git", "rev-parse", "--show-toplevel"],
    capture_output=True,
    text=True,
)
if root_result.returncode != 0:
    output({})
    raise SystemExit(0)

root = Path(root_result.stdout.strip())
status_result = subprocess.run(
    ["git", "status", "--porcelain"],
    cwd=root,
    capture_output=True,
    text=True,
)
if status_result.returncode != 0 or not status_result.stdout.strip():
    output({})
    raise SystemExit(0)

check_result = subprocess.run(
    [str(root / "scripts" / "agent-check.sh")],
    cwd=root,
    capture_output=True,
    text=True,
)
if check_result.returncode == 0:
    output({})
    raise SystemExit(0)

details = "\n".join(
    line for line in (check_result.stdout + check_result.stderr).splitlines()[-12:]
)
output(
    {
        "decision": "block",
        "reason": (
            "Repository oversight checks failed. Fix the reported issue before "
            "finishing the turn, then run ./scripts/agent-check.sh again.\n"
            f"{details}"
        ),
    }
)
