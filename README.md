# AI Kanban Board

A simple Dockerized Kanban board built with:

- React single-page frontend
- Node.js / Express backend
- MySQL database
- Gemini-powered summaries, standup notes, and smart tagging

The board supports columns, cards, due dates, editing, deleting, drag-and-drop
moving and manual reordering, tag filtering, and board sorting by due date or
manual priority. The collapsible AI Notes area generates a compact daily
briefing, spoken standup notes, or both. Smart tags group cards by shared themes.

## Run the app

```bash
cp .env.example .env
# Add your Gemini API key and replace the example database passwords in .env

docker compose up --build
```

Open:

- Frontend: http://localhost:3000
- Backend health check: http://localhost:5000/api/health
- MySQL: localhost:3306

## Environment variables

```env
AI_API_KEY=your_gemini_key_here
AI_MODEL=gemini-2.5-flash-lite
AI_PROVIDER=gemini
VITE_API_BASE_URL=http://localhost:5000/api
CORS_ORIGINS=http://localhost:3000
MYSQL_ROOT_PASSWORD=change-me-root-password
MYSQL_DATABASE=kanban
MYSQL_USER=change-me-app-user
MYSQL_PASSWORD=change-me-app-password
```

The MySQL values are read from `.env` by Docker Compose so real database credentials do not need to be committed.
`CORS_ORIGINS` is a comma-separated allowlist. Add the deployed frontend origin
before exposing the backend anywhere beyond local development.

## AI features

Click **Generate Daily Summary**, **Generate Standup Notes**, or **Generate Smart Tags** in the UI.

The AI response is intentionally compact:

```json
{
  "source": "gemini",
  "summary": "The main risk today is keeping the demo path stable while finishing the payment work. Start by resolving the login flow, then handle the payment integration before spending time on polish or documentation.",
  "suggestedOrder": [
    "Fix login redirect bug",
    "Complete payment integration",
    "Write README setup notes"
  ]
}
```

The summary uses Gemini Flash-Lite with thinking disabled, a compact prompt, and a short output limit to keep response time low. If no key is provided or the request takes too long, the app uses a deterministic local fallback summary based on due dates and board order.

Standup notes use the same fast path and return short `completed`, `inProgress`,
and `blockers` lists.

Smart tags use a compact prompt that favors themes shared by multiple cards.
Each card receives zero to three persistent tags. Click a tag to filter the
board, click it again to deselect it, or use **Clear filters**.

## Board ordering

- **Manual** preserves the drag-and-drop order.
- **Urgency** sorts by the card's manually selected priority: `urgent`, `high`,
  `normal`, then `low`. Due date breaks ties.
- **Due date** sorts dated cards first, then preserves manual order for ties.

Urgency sorting intentionally uses no hidden score, keyword inference, or AI
priority changes.

## Agent workflow

The repository includes an `AGENTS.md` project briefing, a project-local Codex
`Stop` hook, and an optional Git pre-commit hook. Together they give coding
agents durable context and run lightweight checks before work is handed off.

Run the shared checks directly:

```bash
./scripts/agent-check.sh
```

Enable the Git hook once after cloning:

```bash
./scripts/install-git-hooks.sh
```

For the rationale, Codex hook trust step, and AI smoke checks, see
[`docs/agent-workflow.md`](docs/agent-workflow.md).

## API routes

### Board

```http
GET /api/board
```

Returns columns and cards.

### Cards

```http
POST /api/cards
PUT /api/cards/:id
PUT /api/cards/:id/move
DELETE /api/cards/:id
```

Use the dedicated move route for column changes so persisted card order remains
consistent.

### AI

```http
POST /api/ai/daily-summary
POST /api/ai/standup-notes
POST /api/ai/smart-tags
```

The daily-summary route returns:

```json
{
  "source": "gemini",
  "summary": "A higher-level briefing for the current board.",
  "suggestedOrder": ["Task one", "Task two"]
}
```

## Project structure

```text
kanban-ai-board/
  docker-compose.yml
  .env.example
  README.md
  database/
    init.sql
  backend/
    Dockerfile
    package.json
    package-lock.json
    src/
      server.js
      db.js
      routes/
        boardRoutes.js
        cardRoutes.js
        aiRoutes.js
  frontend/
    Dockerfile
    package.json
    package-lock.json
    index.html
    src/
      main.jsx
      styles.css
```

## Notes

- MySQL is seeded with three columns and realistic sample cards.
- Cards can be moved between columns and reordered within a column by dragging.
- Existing local databases receive the additive `tags` column during backend
  startup. Fresh databases receive the full schema from `database/init.sql`.
- Data persists in the Docker volume `mysql_data`.
- Docker builds use committed npm lockfiles with `npm ci` for repeatable
  dependency installs.
- To reset the database and reload the seed data, run:

```bash
docker compose down -v
docker compose up --build
```

## Security scope

This repository is a local demo application, not a production-ready
multi-user service. The API has input validation, bounded JSON requests,
origin-restricted CORS, environment-based secrets, and generic server-error
responses. It does not include authentication or authorization. Add those
before exposing the API to untrusted users. The Compose file also publishes the
MySQL port for local inspection; do not publish the database port in production.
AI actions send relevant task content to the configured Gemini provider. Do not
use them with sensitive card data unless that provider is appropriate for your
environment.
