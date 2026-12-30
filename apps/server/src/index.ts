import { join } from "path";
import { Hono } from "hono";
import { recoverInterruptedRuns } from "@researchflow/agent-runtime";
import { logger } from "hono/logger";
import { workflowsRouter } from "./routes/workflows";
import { nodesRouter } from "./routes/nodes";
import { connectionsRouter } from "./routes/connections";
import { executeRouter } from "./routes/execute";
import { diagnosisRouter } from "./routes/diagnosis";
import { uploadRouter } from "./routes/upload";
import { filesRouter } from "./routes/files";
import { llmRouter } from "./routes/llm";
import { exportRouter, importRouter } from "./routes/export-import";
import { libraryRouter } from "./routes/library";

recoverInterruptedRuns();
const app = new Hono();

app.use("*", logger());

app.get("/health", (c) => c.json({ ok: true }));

app.route("/api/workflows", workflowsRouter);
app.route("/api/nodes", nodesRouter);
app.route("/api/connections", connectionsRouter);
app.route("/api/execute", executeRouter);
app.route("/api/diagnosis", diagnosisRouter);
app.route("/api/upload", uploadRouter);
app.route("/api/files", filesRouter);
app.route("/api/llm", llmRouter);
app.route("/api/export", exportRouter);
app.route("/api/import", importRouter);
app.route("/api/library", libraryRouter);

// Production: serve Vite-built frontend from apps/web/dist
// Dev: SERVE_STATIC=0 (or unset with NODE_ENV=development) — Vite dev handles it.
const SERVE_STATIC =
  process.env.SERVE_STATIC === "1" || process.env.NODE_ENV === "production";

if (SERVE_STATIC) {
  const WEB_DIST = process.env.WEB_DIST ?? join(process.cwd(), "apps/web/dist");
  console.log(`[server] serving static frontend from ${WEB_DIST}`);

  app.get("*", async (c) => {
    const url = new URL(c.req.url);
    if (url.pathname.startsWith("/api/")) return c.notFound();

    const assetPath =
      url.pathname === "/" || !url.pathname.includes(".")
        ? "/index.html"
        : url.pathname;
    const file = Bun.file(join(WEB_DIST, assetPath));
    if (!(await file.exists())) {
      // SPA fallback to index.html
      const indexFile = Bun.file(join(WEB_DIST, "index.html"));
      if (await indexFile.exists()) {
        return c.body(indexFile.stream() as ReadableStream, 200, {
          "Content-Type": "text/html",
        });
      }
      return c.notFound();
    }
    return c.body(file.stream() as ReadableStream, 200, {
      "Content-Type": file.type || "application/octet-stream",
    });
  });
}

const port = Number(process.env.PORT ?? 3001);
const hostname = process.env.HOST ?? "127.0.0.1";

const server = Bun.serve({
  port,
  hostname,
  fetch: app.fetch,
  idleTimeout: 0, // SSE keeps connections open
});

console.log(
  `[server] @researchflow/server listening on http://${hostname}:${server.port}`,
);
