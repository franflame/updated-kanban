# Code Review Guide

Review the change as a product change, not only as a passing build.

## Scope

- Does the diff match the request without unrelated refactoring?
- Are existing user changes preserved?
- Are secrets kept out of tracked files?

## Behavior

- For card changes, verify create, edit, drag-and-drop, and delete behavior as relevant.
- For frontend changes, check desktop and narrow layouts for overlap or clipped text.
- For ordering changes, confirm Urgency uses manual priority first and due date only as a tie-breaker.
- For AI changes, run the relevant `./scripts/check-ai-*.sh` scripts and inspect the returned output.
- Confirm the AI fallback still returns a useful response when the provider is unavailable.
- Confirm client input is validated before it reaches MySQL and internal errors are not returned to clients.

## Verification

- Run `./scripts/agent-check.sh`.
- Run the relevant Docker build.
- Use the browser for user-facing changes.
- Call out any check that could not be run.
