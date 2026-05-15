import { desc, like, or } from "drizzle-orm";
import { defineNode } from "../contracts";
import { getDb, libraryItems } from "@researchflow/db";

/**
 * library-search — keyword-search the cross-workflow library and emit the
 * top-K matching items as a markdown document, ready to feed into
 * analyze/summarize/ask downstream.
 *
 * Config:
 *   - query: string (required)
 *   - topK?: number (default 5, max 50)
 *
 * Ranking is the number of distinct query tokens found in title+content,
 * tied broken by recency. Good enough for libraries up to ~10k items;
 * upgrade path is sqlite FTS5 (already noted in routes/library.ts).
 */
export const librarySearchNode = defineNode({
  type: "library-search",
  category: "data",
  requiresLLM: false,
  async execute({ config }) {
    const query = String(config.query ?? "").trim();
    if (!query) {
      throw new Error("请在配置中填写检索关键词（query）");
    }
    const topK = Math.min(Math.max(Number(config.topK ?? 5) || 5, 1), 50);

    const tokens = query
      .split(/\s+/)
      .filter((t) => t.length > 0)
      .slice(0, 8);
    if (tokens.length === 0) return { output: `# 文献库检索：${query}\n\n（无关键词）` };

    const db = await getDb();
    const conditions = tokens.flatMap((tok) => {
      const pat = `%${tok}%`;
      return [like(libraryItems.title, pat), like(libraryItems.content, pat)];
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
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    if (scored.length === 0) {
      return { output: `# 文献库检索：${query}\n\n未命中任何记录。` };
    }

    const lines: string[] = [];
    lines.push(`# 文献库检索：${query}`);
    lines.push("");
    lines.push(`匹配 ${scored.length} 条`);
    lines.push("");
    scored.forEach(({ row, score }, i) => {
      lines.push(`## ${i + 1}. ${row.title}`);
      lines.push(`**来源**: ${row.source} · **匹配度**: ${score}/${tokens.length}`);
      if (row.tags && row.tags !== "[]") {
        try {
          const tags = JSON.parse(row.tags) as string[];
          if (tags.length > 0) lines.push(`**标签**: ${tags.join(", ")}`);
        } catch { /* malformed tags, skip */ }
      }
      lines.push("");
      lines.push(row.content.slice(0, 2000) + (row.content.length > 2000 ? "\n\n…（已截断）" : ""));
      lines.push("");
    });

    return { output: lines.join("\n") };
  },
});
