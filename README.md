# ResearchFlow

AI-assisted research topic selection visual editor (AI 辅助科研选题可视化编辑器). Drag nodes onto an infinite canvas, wire them up, and let LLMs run the resulting analysis pipeline.

**Bun-native** end to end — no Node.js, no Next.js, no `better-sqlite3` in app code.

## Tech Stack

| Layer | Tech |
|---|---|
| Runtime / pkg manager / test runner | **Bun 1.3+** |
| Frontend | Vite 7 + React 19 + tldraw 5 + Tailwind v4 + zustand |
| Backend | Bun.serve + Hono 4 |
| Database | `bun:sqlite` + Drizzle ORM |
| LLM | Vercel AI SDK (OpenAI, Anthropic) |
| PDF | unpdf (no native deps) |
| Streaming | Web `ReadableStream` + SSE |

## Architecture

```
researchflow/
├── apps/
│   ├── web/                    # Vite + React SPA (dev :3000)
│   └── server/                 # Bun.serve + Hono (:3001, also serves SPA in prod)
└── packages/
    ├── shared/                 # types, validators, module registry
    ├── db/                     # bun:sqlite + drizzle schema
    ├── llm/                    # Vercel AI SDK wrapper
    ├── prompts/                # prompt builders
    └── agent-runtime/          # NodeExecutor + scheduler + 9 nodes
```

Dependency direction (acyclic): `agent-runtime → {llm, prompts, db, shared}`; `apps/* → packages/*`.

**`apps/server` + `packages/agent-runtime` are framework-free.** They can run without `apps/web` — e.g. as a CLI, a worker, or behind a different frontend.

## Quick Start

Requires [Bun](https://bun.sh) 1.3+.

```bash
bun install
bun run db:push        # create local SQLite at ./data/researchflow.db
bun run dev            # Vite :3000 + Hono :3001 concurrently
```

Open [http://localhost:3000](http://localhost:3000). API keys are entered in the in-app **Settings** panel and stored in browser localStorage.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Concurrently runs Vite (`:3000`) + Hono (`:3001`, `--hot` reload) |
| `bun run dev:web` | Vite dev server only |
| `bun run dev:server` | Hono server only (with hot reload) |
| `bun run build` | Vite builds the SPA to `apps/web/dist/` |
| `bun run start` | Single Bun process: `apps/server` serves API + static SPA on `:3001` |
| `bun run test` | `bun test` — runs `*.test.ts` across all packages |
| `bun run typecheck` | `tsc --noEmit` for the whole workspace |
| `bun run lint` | ESLint over `apps/` + `packages/` |
| `bun run db:push` | Apply Drizzle schema → SQLite (creates `./data/` if missing) |

## Features

- **9 module types**: PDF input, text input, image input, analyze, summarize, idea generation, evaluate, decide, ask.
- **Drag-and-drop canvas** with tldraw: place nodes, connect ports, visually build research workflows.
- **Multi-provider LLM**: OpenAI + Anthropic, with per-node and per-idea-slot model selection.
- **SSE streaming** for both `/api/execute` (workflow runs) and `/api/llm/stream` (direct chat).
- **Workflow management**: create, switch, delete, import (JSON), export (JSON).
- **File uploads**: PDF (text extraction via unpdf), text, images. Cascade-deleted when the owning node is removed.
- **Multi-model idea generation**: each "idea slot" can use a different model/provider.
- **Cycle detection**: the scheduler rejects cyclic graphs before execution.
- **Abort signal**: `/api/execute` honors `request.signal` so the UI's "cancel" button actually stops in-flight LLM calls.

## API

All endpoints live on the Hono server (`:3001` in dev; same port as web in prod):

| Endpoint | Method | Description |
|---|---|---|
| `/health` | GET | Liveness probe |
| `/api/workflows` | GET / POST | List or create workflows |
| `/api/workflows/:id` | GET / PUT / DELETE | Read / update / delete a workflow |
| `/api/nodes` | POST / PUT / DELETE | Manage nodes (single) |
| `/api/nodes/:workflowId` | GET | List all nodes for a workflow |
| `/api/nodes/batch` | POST | Bulk upsert nodes |
| `/api/connections` | GET / POST / DELETE | Manage connections |
| `/api/execute` | POST | Execute from a node (SSE response) |
| `/api/upload` | POST | Upload a file (multipart form) |
| `/api/files/:path` | GET | Stream an uploaded file (`Bun.file` zero-copy) |
| `/api/llm/test` | POST | Test an LLM provider/key |
| `/api/llm/stream` | POST | Direct LLM streaming chat (SSE) |
| `/api/export?workflowId=...` | GET | Export workflow as JSON |
| `/api/import` | POST | Import workflow from JSON |

## Environment Variables

See [`.env.example`](.env.example) for the full list. Server-side highlights:

- `PORT` — Hono port (default `3001`).
- `DATABASE_URL` — SQLite path (default `./data/researchflow.db`).
- `UPLOAD_DIR` — upload directory (default `./uploads`).
- `WEB_DIST` — directory of the built SPA (default `./apps/web/dist`).
- `SERVE_STATIC=1` / `NODE_ENV=production` — server serves the SPA in addition to the API.

LLM API keys are entered in the UI; they're never read from environment variables.

## Adding a Node Type

See [AGENTS.md](AGENTS.md). TL;DR: one file in `packages/agent-runtime/src/nodes/`, one line in `registry.ts`, one entry in `packages/shared/src/registry.ts`. No engine changes.

## Production

```bash
bun install --frozen-lockfile
bun run build
NODE_ENV=production bun apps/server/src/index.ts
# (or: bun run start)
```

A single Bun process serves both `/api/*` and the static SPA on `:3001`. No reverse proxy required.

### Docker

```bash
docker build -t researchflow .
docker run -d -p 3001:3001 \
  -v researchflow-data:/app/data \
  -v researchflow-uploads:/app/uploads \
  researchflow
```

The image is multi-stage (Bun deps → Vite build → minimal runner) and only depends on `oven/bun:1-alpine`.

## Testing

```bash
bun test                  # all tests
bun test --watch          # watch mode
bun test packages/prompts # filter by path
```

Tests live next to their packages (`packages/<name>/test/*.test.ts`). They use `bun:test`'s built-in `describe / it / expect / mock`.

## License

MIT
