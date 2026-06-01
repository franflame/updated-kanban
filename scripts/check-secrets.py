#!/usr/bin/env python3
import argparse
import re
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MAX_SCAN_BYTES = 1_000_000
PLACEHOLDER_MARKERS = ("change-me", "your_", "example", "placeholder", "${", "<")
SECRET_PATTERNS = (
    ("Google-style API key", re.compile(r"AIza[0-9A-Za-z_-]{20,}")),
    ("OpenAI-style API key", re.compile(r"sk-[0-9A-Za-z_-]{20,}")),
    ("private key material", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
)
ASSIGNMENT_PATTERN = re.compile(
    r"(?im)^\s*(AI_API_KEY|MYSQL_ROOT_PASSWORD|MYSQL_PASSWORD|DB_PASSWORD)"
    r"[ \t]*[:=][ \t]*[\"']?([^\"'\s#]*)"
)


def git_output(*args):
    result = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    return [line for line in result.stdout.splitlines() if line]


def candidate_paths(staged):
    if staged:
        return git_output("diff", "--cached", "--name-only", "--diff-filter=ACMR")
    return git_output("ls-files", "-co", "--exclude-standard")


def read_content(path, staged):
    if staged:
        result = subprocess.run(
            ["git", "show", f":{path}"],
            cwd=ROOT,
            capture_output=True,
            check=False,
        )
        return result.stdout if result.returncode == 0 else b""
    file_path = ROOT / path
    return file_path.read_bytes() if file_path.is_file() else b""


def is_forbidden_env_file(path):
    name = Path(path).name
    return name == ".env" or (name.startswith(".env.") and name != ".env.example")


def looks_like_placeholder(value):
    if not value:
        return True
    lowered = value.lower()
    return any(marker in lowered for marker in PLACEHOLDER_MARKERS)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--staged", action="store_true")
    args = parser.parse_args()
    failures = []

    for path in candidate_paths(args.staged):
        if is_forbidden_env_file(path):
            failures.append(f"{path}: local environment files must not be committed")
            continue

        content = read_content(path, args.staged)
        if not content or len(content) > MAX_SCAN_BYTES or b"\0" in content:
            continue

        text = content.decode("utf-8", errors="ignore")
        for label, pattern in SECRET_PATTERNS:
            if pattern.search(text):
                failures.append(f"{path}: possible {label}")

        for match in ASSIGNMENT_PATTERN.finditer(text):
            key, value = match.groups()
            if value and not looks_like_placeholder(value):
                failures.append(f"{path}: {key} appears to contain a committed value")

    if failures:
        print("Secret scan failed:")
        for failure in sorted(set(failures)):
            print(f"  - {failure}")
        raise SystemExit(1)

    print("Secret scan passed.")


if __name__ == "__main__":
    main()
