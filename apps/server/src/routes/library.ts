import { Hono } from "hono";
import {
  createLibraryItem,
  deleteLibraryItem,
  listLibraryItems,
  searchLibraryItems,
} from "@researchflow/agent-runtime";
import { createLibraryItemSchema } from "@researchflow/shared";
import { parseJsonBody } from "../http/json";

export const libraryRouter = new Hono();

/**
 * GET /api/library
 * List most recent items, optionally filtered by ?source= or ?workflowId=.
 */
libraryRouter.get("/", async (c) => {
  const source = c.req.query("source");
  const workflowId = c.req.query("workflowId");
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50) || 50, 1), 200);
  const rows = await listLibraryItems({ source, workflowId, limit });
  return c.json({ items: rows });
});

/**
 * POST /api/library
 * Body: { id?, workflowId?, source, title, content, tags?, metadata? }
 * Returns the inserted row.
 */
libraryRouter.post("/", async (c) => {
  const parsed = await parseJsonBody(c, createLibraryItemSchema);
  if (!parsed.ok) return parsed.response;

  const row = await createLibraryItem(parsed.data);
  return c.json({ item: row }, 201);
});

/**
 * GET /api/library/search?q=keyword&topK=10
 * Tokenises q on whitespace and OR-matches each token against title/content
 * with case-insensitive LIKE. Ranking = number of distinct tokens matched
 * (computed in JS — fine for libraries under ~10k items).
 *
 * NOTE: An FTS5 virtual table is a clear next upgrade; this implementation
 * is intentionally dependency-free and ships value today.
 */
libraryRouter.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const topK = Math.min(Math.max(Number(c.req.query("topK") ?? 10) || 10, 1), 50);
  if (!q) return c.json({ items: [] });

  const items = await searchLibraryItems(q, topK);
  return c.json({ items });
});

/**
 * DELETE /api/library/:id
 */
libraryRouter.delete("/:id", async (c) => {
  const id = c.req.param("id");
  await deleteLibraryItem(id);
  return c.json({ ok: true });
});
