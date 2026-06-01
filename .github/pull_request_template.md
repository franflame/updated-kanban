## What changed

Describe the user-facing or engineering change.

## Verification

- [ ] Ran `./scripts/agent-check.sh`
- [ ] Ran the relevant Docker build
- [ ] Verified user-facing changes in the browser
- [ ] Ran the relevant `./scripts/check-ai-*.sh` smoke checks for AI-route or prompt changes
- [ ] Updated documentation for user-facing, configuration, or workflow changes

## Review

- [ ] Reviewed the diff for unrelated changes
- [ ] Confirmed no `.env`, API keys, or credentials are included
- [ ] Confirmed API changes validate input and avoid exposing internal errors
- [ ] Noted any check that could not be run
