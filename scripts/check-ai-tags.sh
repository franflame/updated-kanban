#!/bin/sh
set -eu

API_BASE_URL="${API_BASE_URL:-http://localhost:5000/api}"
AI_TAGS_MAX_SECONDS="${AI_TAGS_MAX_SECONDS:-6}"
OUTPUT_FILE="$(mktemp)"
trap 'rm -f "$OUTPUT_FILE"' EXIT

echo "Calling $API_BASE_URL/ai/smart-tags..."
ELAPSED="$(
  curl --fail --silent --show-error \
    --output "$OUTPUT_FILE" \
    --write-out "%{time_total}" \
    --request POST \
    "$API_BASE_URL/ai/smart-tags"
)"

python3 - "$OUTPUT_FILE" "$ELAPSED" "$AI_TAGS_MAX_SECONDS" <<'PY'
import json
import sys

path, elapsed_text, max_seconds_text = sys.argv[1:]
elapsed = float(elapsed_text)
max_seconds = float(max_seconds_text)

with open(path) as response_file:
    data = json.load(response_file)

if not isinstance(data.get("source"), str) or not data["source"]:
    raise SystemExit("Smart-tags check failed: source must be a non-empty string.")
updates = data.get("tagUpdates")
if not isinstance(updates, list):
    raise SystemExit("Smart-tags check failed: tagUpdates must be an array.")
for update in updates:
    if not isinstance(update.get("id"), int):
        raise SystemExit("Smart-tags check failed: every update needs an integer id.")
    tags = update.get("tags")
    if not isinstance(tags, list) or not 1 <= len(tags) <= 3:
        raise SystemExit("Smart-tags check failed: every update needs one to three tags.")
    if not all(isinstance(tag, str) and tag for tag in tags):
        raise SystemExit("Smart-tags check failed: tags must be non-empty strings.")
if elapsed > max_seconds:
    raise SystemExit(
        f"Smart-tags check failed: response took {elapsed:.2f}s; limit is {max_seconds:.2f}s."
    )

print(
    f"Smart-tags check passed: source={data['source']}, time={elapsed:.2f}s, "
    f"tagged_cards={len(updates)}"
)
PY
