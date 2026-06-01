#!/bin/sh
set -eu

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

MODE="${1:---working-tree}"

echo "Checking whitespace..."
if [ "$MODE" = "--staged" ]; then
  git diff --cached --check
else
  git diff --check
  git diff --cached --check
fi

echo "Scanning source files for committed secrets..."
if [ "$MODE" = "--staged" ]; then
  python3 scripts/check-secrets.py --staged
else
  python3 scripts/check-secrets.py
fi

if command -v docker >/dev/null 2>&1 && [ -f .env ]; then
  echo "Validating Docker Compose interpolation..."
  docker compose config --quiet
else
  echo "Skipping Docker Compose interpolation check: docker or .env is unavailable."
fi

if command -v node >/dev/null 2>&1; then
  echo "Checking backend JavaScript syntax..."
  for file in backend/src/*.js backend/src/routes/*.js; do
    node --check "$file"
  done
else
  echo "Skipping backend JavaScript syntax check: node is unavailable."
fi

echo "Agent checks passed."
