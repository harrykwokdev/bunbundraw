# ResearchFlow

[![Live Demo](https://img.shields.io/badge/Live-Demo-22c55e?logo=github)](https://harrykwokdev.github.io/bunbundraw/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Bun](https://img.shields.io/badge/Bun-1.3+-fbf0df?logo=bun&logoColor=000)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=fff)](https://www.typescriptlang.org)
[![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=000)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=fff)](https://vitejs.dev)
[![tldraw](https://img.shields.io/badge/tldraw-5-000)](https://tldraw.dev)
[![Hono](https://img.shields.io/badge/Hono-4-e36002?logo=hono&logoColor=fff)](https://hono.dev)

A visual research agent (可视化科研 Agent). Drag nodes onto an infinite canvas, wire them up, and let an LLM-driven pipeline do the analysis — or hand the agent a research goal and let it plan the workflow for you.

**Bun-native** end to end — no Node.js, no Next.js, no `better-sqlite3` in app code.

## What it can do

- 📄 Read your PDFs and text
- 🔬 Fetch papers from arXiv, scrape web pages
- 📚 Build a cross-workflow library and search it later
- 🧭 Take a free-form research goal and auto-plan a DAG of nodes
- 🔍 Analyse, summarise, brainstorm ideas, evaluate them, decide
- 🧐 Self-critique with structured scores and 🔁 iteratively refine until a quality threshold is met
- 💬 Free-form Q&A against any combination of the above

## Demo

**🌐 Live UI preview**: [harrykwokdev.github.io/bunbundraw](https://harrykwokdev.github.io/bunbundraw/)

Choose **打开示例画布** to explore a saved comparison of DPR and BEIR. Click
either citation to highlight the matching abstract excerpt and open its source.
You can also type a goal and choose **添加到画布** to create your own nodes.
The demo uses a lightweight React and SVG canvas. Drag a node, change its
inputs in the inspector, or create a follow-up question. Refreshing resets
the demo. No API key is needed. For the full tldraw editor, model execution,
uploads and saved workflows, follow the [local setup](#quick-start).

### Continue research on the canvas · v0.2.0-preview.1

Select a completed, up-to-date answer and choose **继续研究**. Pick the sources to review and optionally allow one arXiv paper by ID. **开始诊断** asks the model to identify gaps. If the evidence is sufficient or the gap cannot be filled within that scope, the agent explains why it stopped.

When the agent proposes a [new branch](docs/phase-3c/AC-02-preview.png), check the sources and call limits before choosing **确认并继续**. The agent keeps the original answer, reuses selected sources, and checks the new answer against the passages it read. A round allows up to three model requests and one lookup. Open the [research history](docs/phase-3c/journal.png) to see what ran and why it stopped.

![A new answer on the canvas reuses DPR, adds BEIR and flags the missing cost comparison](docs/phase-3c/AC-02-answer.png)

The screenshot and [continuation checks](progress.md) use fixed examples. Legacy workflow regression and a live DeepSeek Flash review are [still pending](todo.md).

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
    └── agent-runtime/          # NodeExecutor + scheduler + 15 node types
```

Dependency direction (acyclic): `agent-runtime → {llm, prompts, db, shared}`; `apps/* → packages/*`.

**`apps/server` + `packages/agent-runtime` are framework-free.** They can run without `apps/web` — e.g. as a CLI, a worker, or behind a different frontend.

## Quick Start

Requires [Bun](https://bun.sh) 1.3+.

```bash
bun install
bun run dev            # migrations run automatically; Vite :3000 + Hono :3001
```

Open [http://localhost:3000](http://localhost:3000). API keys are entered in the in-app **Settings** panel and stored in browser localStorage.

### Run a visual workflow

1. Enter a goal on an empty canvas or open **Agent** with no materials selected. Choose a model and generate a plan. Execution waits for your review.
2. Open a step in the plan to see its purpose and adjust the inputs, prompt or model. New model-powered steps inherit the Planner's model. Dashed lines show which node generated a step or idea. Solid lines carry data.
3. Preview the execution scope, including any library writes. **运行计划** runs the reviewed steps without regenerating them. **仅此步** reads local text or PDFs and reuses completed inputs. **连同上下游** runs a branch and its dependencies. Select a search or fetch node directly to refresh a cached result.
4. Follow progress, cancel or jump to a failed step on the canvas. Partial success means at least one output branch succeeded while another failed.
5. Select one or more materials or completed results and choose **问 Agent**. Each follow-up becomes a connected question node. In a new answer, click a numbered citation to inspect the corresponding model input and locate its source. Citations identify input materials and do not verify claims.

Editing a dependency marks affected answers **待更新**. You can still read the previous answer, but you must rerun it before reusing it or opening its citations. Replanning replaces the generated steps after confirmation and validation. If a new plan would disconnect a manually wired branch, the previous graph stays in place and the Planner explains the conflict.

### Review the evidence

Answers, analyses and reviews link citations to individual papers, PDF pages and other inputs. Open a citation to see matching text, jump to the original node or follow the source link. Exact matches confirm that a passage was present in the input. Check the context before accepting a claim. See the [DeepSeek Flash research run and reproduction guide](docs/phase-2.md).

Settings offers provider presets, account model discovery for supported endpoints, and a connection test. Select a version on an individual step to keep the default configuration intact. Local Ollama accepts an empty key. A canvas URL can reopen the selected step in the same local project.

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
| `bun run db:generate` | Generate a tracked Drizzle migration after schema changes |
| `bun run db:migrate` | Apply tracked migrations manually (the server also runs them on startup) |

## Features

### Node types (15 total)

**Data sources** (no LLM required)
- 📄 `pdf-input` — upload PDF, extract text (unpdf, no native deps)
- 📝 `text-input` — paste raw text
- 🔬 `arxiv-search` — query arXiv API, return top-K papers with abstracts
- 🌐 `web-fetch` — download URL, strip boilerplate, extract main text
- 📚 `library-search` — full-text search the cross-workflow library

**Workflow functions**
- 🔍 `analyze` — single-source 4-axis breakdown (problem / method / contribution / limitation)
- 📋 `summarize` — multi-source synthesis with theme/gap/comparison extraction
- 💡 `idea-gen` — generate research directions; supports multi-model "idea slots"
- 📊 `evaluate` — multi-dimensional scoring of ideas
- ✅ `decide` — pick a direction, output reasoning + risks + next steps
- 💬 `ask` — free-form Q&A against any input
- 🧭 `planner` — turn a natural-language research goal into a DAG, auto-materialised on canvas
- 🧐 `critic` — strict structured review with per-dimension scores and concrete suggestions
- 🔁 `refine` — self-critique → self-rewrite loop until a quality threshold is met
- 💾 `library-save` — persist upstream output to the cross-workflow library without an LLM

### Platform

- **Drag-and-drop canvas** with tldraw 5: place nodes, connect ports, visually build research workflows.
- **Multi-provider LLM**: OpenAI + Anthropic, with per-node and per-idea-slot model selection.
- **SSE streaming** for both `/api/execute` (workflow runs) and `/api/llm/stream` (direct chat).
- **Workflow management**: create, switch, delete, import (JSON), export (JSON).
- **Cross-workflow library**: items outlive the workflow that produced them; keyword-ranked search.
- **File uploads**: PDF (text extraction via unpdf). Files are cascade-deleted when the owning node is removed.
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
| `/api/nodes/sync` | POST | Atomically synchronize the current nodes and connections |
| `/api/connections` | GET / POST / DELETE | Manage connections |
| `/api/execute` | POST | Start one run per workflow with optional `runId`, `modelsByNode` and `scope` (`branch` by default, `node` for a single step or `plan` for a Planner's generated steps). SSE reports node progress, then `done`, `partial`, `error` or `cancelled` before `[DONE]`. |
| `/api/execute/cancel` | POST | Stop a matching run using its `workflowId` and `runId` |
| `/api/upload` | POST | Upload a file (multipart form) |
| `/api/files/:path` | GET | Stream an uploaded file (`Bun.file` zero-copy) |
| `/api/llm/test` | POST | Test an LLM provider/key |
| `/api/llm/models` | POST | List account model IDs for a supported preset |
| `/api/llm/stream` | POST | Direct LLM streaming chat (SSE) |
| `/api/export?workflowId=...` | GET | Export workflow as JSON |
| `/api/import` | POST | Import workflow from JSON |
| `/api/library` | GET / POST | List or create library items |
| `/api/library/search?q=...` | GET | Keyword-ranked search across the library |
| `/api/library/:id` | DELETE | Remove a library item |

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
