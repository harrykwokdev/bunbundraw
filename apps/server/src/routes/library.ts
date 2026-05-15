import { Hono } from "hono";
import { desc, eq, like, or, sql } from "drizzle-orm";
import { getDb, libraryItems } from "@researchflow/db";

export const libraryRouter = new Hono();

/**
 * GET /api/library
 * List most recent items, optionally filtered by ?source= or ?workflowId=.
 */
libraryRouter.get("/", async (c) => {
  const db = await getDb();
  const source = c.req.query("source");
  const workflowId = c.req.query("workflowId");
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50) || 50, 1), 200);

  let q = db.select().from(libraryItems).$dynamic();
  if (source) q = q.where(eq(libraryItems.source, source));
  else if (workflowId) q = q.where(eq(libraryItems.workflowId, workflowId));
  const rows = await q.orderBy(desc(libraryItems.createdAt)).limit(limit);
  return c.json({ items: rows });
});

/**
 * POST /api/library
 * Body: { id?, workflowId?, source, title, content, tags?, metadata? }
 * Returns the inserted row.
 */
libraryRouter.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return c.json({ error: "Invalid body" }, 400);
  }
  const { source, title, content } = body as Record<string, unknown>;
  if (typeof source !== "string" || typeof title !== "string" || typeof content !== "string") {
    return c.json({ error: "source/title/content are required strings" }, 400);
  }

  const db = await getDb();
  const id = (body.id as string) || crypto.randomUUID();
  const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags) : "[]";
  const metadata = body.metadata ? JSON.stringify(body.metadata) : null;
  const row = {
    id,
    workflowId: (body.workflowId as string) || null,
    source,
    title,
    content,
    tags,
    metadata,
    createdAt: Date.now(),
  };
  await db.insert(libraryItems).values(row);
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

  const tokens = q.split(/\s+/).filter((t) => t.length > 0).slice(0, 8);
  if (tokens.length === 0) return c.json({ items: [] });

  const db = await getDb();
  const conditions = tokens.flatMap((tok) => {
    const pat = `%${tok}%`;
    return [
      like(libraryItems.title, pat),
      like(libraryItems.content, pat),
    ];
  });
  const rows = await db
    .select()
    .from(libraryItems)
    .where(or(...conditions))
    .orderBy(desc(libraryItems.createdAt))
    .limit(200);

  const scored = rows
    .map((r) => {
      const hay = (r.title + " " + r.content).toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (hay.includes(t.toLowerCase())) score++;
      }
      return { row: r, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((x) => x.row);

  return c.json({ items: scored });
});

/**
 * DELETE /api/library/:id
 */
libraryRouter.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = await getDb();
  await db.delete(libraryItems).where(eq(libraryItems.id, id));
  return c.json({ ok: true });
});

// Re-export to silence unused-import lint when sql isn't directly referenced.
void sql;
