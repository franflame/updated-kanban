# Agent Workflow

This repository keeps agent instructions and checks close to the code so IDE
agents, CLI agents, and human contributors share the same expectations.

## Layers

### 1. Durable context

`AGENTS.md` is the project briefing for coding agents. It records the repo map,
the commands that matter, constraints learned during development, and what
"done" means. This avoids repeating a long prompt in every agent session.

### 2. Codex lifecycle hook

`.codex/hooks.json` registers a project-local Codex `Stop` hook. When Codex tries
to finish a turn after editing the repo, `.codex/hooks/validate_stop.py` runs
`scripts/agent-check.sh`. If the deterministic checks fail, the hook asks Codex
to continue working and fix the issue before stopping.

Codex requires project hooks to be reviewed and trusted before running them.
Use `/hooks` in Codex to inspect and trust this hook after cloning the repo or
after the hook definition changes.

### 3. Git pre-commit hook

The Git hook runs the same lightweight checks on staged changes. Enable it once:

```bash
./scripts/install-git-hooks.sh
```

This is intentionally opt-in because Git does not enable repository hook paths
automatically after cloning.

### 4. AI smoke checks

The AI features have separate integration smoke checks:

```bash
docker compose up -d
./scripts/check-ai-summary.sh
./scripts/check-ai-standup.sh
./scripts/check-ai-tags.sh
```

They verify that each endpoint returns the expected JSON shape and completes
within the configured response-time budget. It does not judge writing quality;
review the actual output when changing a prompt.

### 5. Human review

`.github/pull_request_template.md` and `docs/code-review.md` keep a human review
step in the loop. Hooks catch deterministic mistakes. A reviewer still checks
product behavior, scope, and whether the summary remains useful.

## Shared lightweight check

Run this directly at any time:

```bash
./scripts/agent-check.sh
```

It checks whitespace, scans tracked source files for likely committed secrets,
validates Compose interpolation when `.env` exists, and syntax-checks backend
JavaScript when `node` is available.
