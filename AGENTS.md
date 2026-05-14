# ResearchFlow — Agent Instructions

This project is **Bun-native** (no Node.js, no Next.js). Read this file before generating code.

## Runtime & Tooling

- **Bun 1.3+** for runtime, package manager, test runner, and SQLite driver.
- Use `bun:sqlite` (not `better-sqlite3` in app code — it remains only as a `drizzle-kit` peer dep).
- Use `Bun.file()` / `Bun.write()` over `fs.readFile` / `fs.writeFile` where possible.
- Use `crypto.randomUUID()` over the `uuid` npm package.
- Use `bun:test` for tests (`mock.module()` for module mocks; `mock()` for fns).

## Architecture

Monorepo with Bun workspaces. Two apps + five packages.

```
apps/
├── web/       # Vite + React 19 SPA — frontend only, dev :3000
└── server/    # Bun.serve + Hono — backend, :3001 (also serves SPA in prod)
packages/
├── shared/         # types, zod validators, module registry — no internal deps
├── db/             # bun:sqlite + drizzle schema/client
├── llm/            # Vercel AI SDK wrapper (streamChat, generateStructured)
├── prompts/        # pure prompt builder functions per module type
└── agent-runtime/  # NodeExecutor contract + 9 nodes + scheduler + pdf parser
```

**Dependency direction is strictly one-way** (acyclic):

```
agent-runtime → llm, prompts, db, shared
llm, prompts  → shared
db            → (no internal deps)
apps/server   → agent-runtime, db, shared, llm
apps/web      → agent-runtime (for output-parser types), shared
```

Never introduce a cycle. If you need a type used by two packages, put it in `@researchflow/shared`.

## Adding a New Node Type

Single-file change. Do NOT modify `engine.ts`.

1. Create `packages/agent-runtime/src/nodes/<type>.ts`:

   ```ts
   import { defineNode } from "../contracts";
   import { collectStream, getInputs, requireApiKey } from "../helpers";
   import { buildMyPrompt } from "@researchflow/prompts";

   export const myNode = defineNode({
     type: "my-type",
     category: "function",     // or "data"
     requiresLLM: true,
     async execute(ctx) {
       requireApiKey(ctx);
       const inputs = getInputs(ctx);
       const messages = buildMyPrompt(inputs);
       return { output: await collectStream(messages, ctx, ctx.llm) };
     },
   });
   ```

2. Register it in `packages/agent-runtime/src/registry.ts` (one line in `ALL`).
3. If the node has a UI representation, add entry to `packages/shared/src/registry.ts` (`MODULES` map).

Do NOT add switch-case logic to `engine.ts`.

## Adding a New API Route

1. Create `apps/server/src/routes/<resource>.ts` exporting a `Hono` router.
2. Mount in `apps/server/src/index.ts` via `app.route("/api/<resource>", ...)`.
3. For SSE, use `streamSSE(c, async (stream) => ...)` from `hono/streaming`.
4. For input validation, add a zod schema to `packages/shared/src/validators.ts`.

## tldraw 5 Integration Constraints

These rules exist because we hit real bugs after violating them.

- **Do NOT wrap the app in `<StrictMode>`.** tldraw 5's `<Tldraw>` editor
  holds internal store/listener state that breaks under StrictMode's
  dev-mode double-mount (mount → unmount → mount): React DOM rebinds to
  the second editor instance while our `useEffect` closures still point
  at the first editor that was already destroyed, so
  `editor.createShape(...)` silently no-ops. See `apps/web/src/main.tsx`.
- **Drag/drop listeners that compete with tldraw's own drop handling
  must register in the capture phase** (`addEventListener(type, fn, true)`)
  and `stopPropagation()` once they've matched our mime type. tldraw 5
  registers its own drop handlers (to support pasting images/PDFs onto
  the canvas) and consumes events in the bubble phase. Without capture
  + stopPropagation, our document-level drop listener never fires.
  See `apps/web/src/components/canvas/Canvas.tsx`.
- **Custom shapes register via `static type` + `static props` on the
  ShapeUtil class**, plus a `declare module '@tldraw/tlschema'` block
  that augments `TLGlobalShapePropsMap`. Both pieces must be present —
  the static fields tell the runtime which shape type the util handles;
  the augmentation gives TS the prop types. See
  `apps/web/src/components/canvas/shapes/{Data,Function}NodeShape.tsx`.

## Don'ts

- Don't reintroduce Next.js, `next/*` imports, RSC, or App Router conventions.
- Don't use `node:fs`/`path` when `Bun.file` works.
- Don't bypass the `NodeExecutor` contract by extending `engine.ts`.
- Don't put business logic in `apps/server/src/routes/*` — keep routes thin; logic belongs in `packages/agent-runtime`.
- Don't import from `apps/web/*` in any package or in `apps/server/*` — apps are leaves.
- Don't add a hard dependency from any package on Hono, Vite, or React.
