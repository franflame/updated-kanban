#!/bin/sh
set -eu

API_BASE_URL="${API_BASE_URL:-http://localhost:5000/api}"
AI_STANDUP_MAX_SECONDS="${AI_STANDUP_MAX_SECONDS:-6}"
OUTPUT_FILE="$(mktemp)"
trap 'rm -f "$OUTPUT_FILE"' EXIT

echo "Calling $API_BASE_URL/ai/standup-notes..."
ELAPSED="$(
  curl --fail --silent --show-error \
    --output "$OUTPUT_FILE" \
    --write-out "%{time_total}" \
    --request POST \
    "$API_BASE_URL/ai/standup-notes"
)"

python3 - "$OUTPUT_FILE" "$ELAPSED" "$AI_STANDUP_MAX_SECONDS" <<'PY'
import json
import sys

path, elapsed_text, max_seconds_text = sys.argv[1:]
elapsed = float(elapsed_text)
max_seconds = float(max_seconds_text)

with open(path) as response_file:
    data = json.load(response_file)

if not isinstance(data.get("source"), str) or not data["source"]:
    raise SystemExit("Standup check failed: source must be a non-empty string.")
for key in ("completed", "inProgress", "blockers"):
    value = data.get(key)
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise SystemExit(f"Standup check failed: {key} must be an array of strings.")
if elapsed > max_seconds:
    raise SystemExit(
        f"Standup check failed: response took {elapsed:.2f}s; limit is {max_seconds:.2f}s."
    )

print(
    f"Standup check passed: source={data['source']}, time={elapsed:.2f}s, "
    f"in_progress_items={len(data['inProgress'])}"
)
PY
