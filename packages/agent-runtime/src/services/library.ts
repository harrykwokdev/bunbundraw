import { desc, eq, like, or } from "drizzle-orm";
import { getDb, libraryItems } from "@researchflow/db";
import type { CreateLibraryItemInput } from "@researchflow/shared";

export interface LibraryListOptions {
  source?: string;
  workflowId?: string;
  limit?: number;
}

function clampLimit(value: number | undefined, fallback: number, max: number) {
  return Math.min(Math.max(value || fallback, 1), max);
}

export async function listLibraryItems(options: LibraryListOptions = {}) {
  const db = await getDb();
  const limit = clampLimit(options.limit, 50, 200);
  let query = db.select().from(libraryItems).$dynamic();

  if (options.source) {
    query = query.where(eq(libraryItems.source, options.source));
  } else if (options.workflowId) {
    query = query.where(eq(libraryItems.workflowId, options.workflowId));
  }

  return query.orderBy(desc(libraryItems.createdAt)).limit(limit);
}

export async function createLibraryItem(input: CreateLibraryItemInput) {
  const db = await getDb();
  const row = {
    id: input.id ?? crypto.randomUUID(),
    workflowId: input.workflowId ?? null,
    source: input.source,
    title: input.title,
    content: input.content,
    tags: JSON.stringify(input.tags ?? []),
    metadata: input.metadata === undefined ? null : JSON.stringify(input.metadata),
    createdAt: Date.now(),
  };

  await db.insert(libraryItems).values(row);
  return row;
}

export async function searchLibraryItems(rawQuery: string, requestedTopK = 10) {
  const query = rawQuery.trim();
  if (!query) return [];

  const tokens = query.split(/\s+/).filter(Boolean).slice(0, 8);
  if (tokens.length === 0) return [];

  const db = await getDb();
  const conditions = tokens.flatMap((token) => {
    const pattern = `%${token}%`;
    return [
      like(libraryItems.title, pattern),
      like(libraryItems.content, pattern),
    ];
  });
  const rows = await db
    .select()
    .from(libraryItems)
    .where(or(...conditions))
    .orderBy(desc(libraryItems.createdAt))
    .limit(200);

  const topK = clampLimit(requestedTopK, 10, 50);
  return rows
    .map((row) => {
      const content = `${row.title} ${row.content}`.toLowerCase();
      const score = tokens.reduce(
        (total, token) => total + Number(content.includes(token.toLowerCase())),
        0,
      );
      return { row, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ row, score }) => ({ ...row, score, tokenCount: tokens.length }));
}

export async function deleteLibraryItem(id: string) {
  const db = await getDb();
  await db.delete(libraryItems).where(eq(libraryItems.id, id));
}
