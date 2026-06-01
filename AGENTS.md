# AI Kanban Board Agent Guide

## Purpose

This repository is a small Dockerized Kanban board with a React frontend, an
Express backend, MySQL storage, and compact Gemini-powered productivity
features. Keep changes narrow, reviewable, and easy to verify locally.

## Repository map

- `frontend/src/main.jsx`: React UI and client-side board state.
- `frontend/src/styles.css`: UI styling and responsive layout.
- `backend/src/routes/cardRoutes.js`: card CRUD and persisted move ordering.
- `backend/src/routes/aiRoutes.js`: compact AI requests and local fallbacks.
- `database/init.sql`: schema and seed data.
- `docker-compose.yml`: local services. Secrets must come from `.env`.
- `scripts/`: deterministic checks agents and humans can run.

## Working agreements

- Read `README.md` and inspect the relevant route or component before editing.
- Keep `.env` local. Never commit credentials, API keys, or private-key material.
- Use `.env.example` for placeholders only.
- Preserve unrelated user changes in a dirty worktree.
- Prefer small changes that reuse the existing React and Express patterns.
- Keep card priority as manually edited metadata only. Do not reintroduce
  AI-driven priority updates, hidden priority scoring, or keyword-based urgency
  inference. The Urgency view sorts only by manual priority, then due date.
- Keep Gemini prompts short. AI endpoints should return only compact structured
  JSON with fast local fallbacks and validate provider output before returning it.
- Keep the API appropriate for local development: validate client input, bound
  request sizes, keep CORS origins explicit, and never return internal server
  error details to clients.
- For frontend changes, verify the affected flow in the browser after rebuilding.

## Validation

Run the lightweight shared checks after code or configuration edits:

```bash
./scripts/agent-check.sh
```

When the Docker stack is available, run the relevant deeper checks:

```bash
docker compose build
docker compose up -d
./scripts/check-ai-summary.sh
./scripts/check-ai-standup.sh
./scripts/check-ai-tags.sh
```

For frontend-only work, also run:

```bash
docker run --rm kanban-ai-board-2-frontend npm run build
```

## Definition of done

- The requested behavior is implemented end to end.
- `./scripts/agent-check.sh` passes.
- Relevant Docker build or browser checks have been run when available.
- AI-route changes pass the relevant `scripts/check-ai-*.sh` smoke checks with
  the stack running.
- The final diff has been reviewed using `docs/code-review.md`.

## Oversight

- The project-local Codex hook in `.codex/hooks.json` runs lightweight checks
  when an agent tries to finish a turn.
- The Git hook in `.githooks/pre-commit` applies the same checks before commits.
- Hooks are guardrails, not a substitute for reviewing the diff.
- See `docs/agent-workflow.md` for setup and rationale.
