# Contributing to ResearchFlow

Thanks for your interest! This project is Bun-native and intentionally small;
contributions that keep it that way are very welcome.

## Before you start

- Read **[AGENTS.md](AGENTS.md)** — it captures the non-obvious rules (no
  `<StrictMode>`, capture-phase drag-drop, the `NodeExecutor` contract).
- Run the local checks first:
  ```bash
  bun install
  bun run db:migrate
  bun run typecheck && bun run lint && bun test
  ```
  All four must pass on `main`.

## Picking something to do

- 🐛 **Bug fix** — open an issue first if it's not obvious, then a PR.
- 🧩 **New node type** — see "Adding a Node Type" in AGENTS.md. The whole
  process is one file in `packages/agent-runtime/src/nodes/`, one line in
  `registry.ts`, one entry in `packages/shared/src/registry.ts`. Do **not**
  modify `engine.ts`.
- 🛠️ **Tooling / infra** — anything that makes dev faster (build splits,
  better error messages, structured logging, observability) is welcome.
- 📚 **Docs / examples** — workflow templates, screenshot recipes,
  recordings.

## Pull-request etiquette

- Branch off `main`. Keep the diff focused on one concern.
- If the change is user-visible, include a one-line update to `README.md`.
- Don't introduce a hard dependency from any `packages/*` on Hono, Vite,
  or React — the apps are leaves; the packages stay framework-free.
- Prefer `Bun.file` / `Bun.write` / `bun:sqlite` over their Node equivalents.
- New tests live next to the package they exercise (`packages/<name>/test/*.test.ts`).

## Design constraints worth knowing

- **Acyclic deps**: `agent-runtime → {llm, prompts, db, shared}`.
  Anything else introduces a cycle. If two packages need the same type,
  put it in `@researchflow/shared`.
- **tldraw 5 quirks**: documented in AGENTS.md. Don't paper over them.
- **No secrets in code**: LLM API keys come from the in-app Settings panel,
  not env vars. Don't change that without discussion.

## License

By contributing, you agree that your contributions will be licensed under the
MIT License (see [LICENSE](LICENSE)).
