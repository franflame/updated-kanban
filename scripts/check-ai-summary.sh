#!/bin/sh
set -eu

API_BASE_URL="${API_BASE_URL:-http://localhost:5000/api}"
AI_SUMMARY_MAX_SECONDS="${AI_SUMMARY_MAX_SECONDS:-6}"
OUTPUT_FILE="$(mktemp)"
trap 'rm -f "$OUTPUT_FILE"' EXIT

echo "Calling $API_BASE_URL/ai/daily-summary..."
ELAPSED="$(
  curl --fail --silent --show-error \
    --output "$OUTPUT_FILE" \
    --write-out "%{time_total}" \
    --request POST \
    "$API_BASE_URL/ai/daily-summary"
)"

python3 - "$OUTPUT_FILE" "$ELAPSED" "$AI_SUMMARY_MAX_SECONDS" <<'PY'
import json
import sys

path, elapsed_text, max_seconds_text = sys.argv[1:]
elapsed = float(elapsed_text)
max_seconds = float(max_seconds_text)

with open(path) as response_file:
    data = json.load(response_file)

if not isinstance(data.get("source"), str) or not data["source"]:
    raise SystemExit("Summary check failed: source must be a non-empty string.")
if not isinstance(data.get("summary"), str) or not data["summary"].strip():
    raise SystemExit("Summary check failed: summary must be a non-empty string.")
order = data.get("suggestedOrder")
if not isinstance(order, list) or not all(isinstance(item, str) for item in order):
    raise SystemExit("Summary check failed: suggestedOrder must be an array of strings.")
if elapsed > max_seconds:
    raise SystemExit(
        f"Summary check failed: response took {elapsed:.2f}s; limit is {max_seconds:.2f}s."
    )

print(f"Summary check passed: source={data['source']}, time={elapsed:.2f}s, items={len(order)}")
PY
