import { defineNode } from "../contracts";
import { searchLibraryItems } from "../services/library";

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
  reuseOutput: true,
  async execute({ config }) {
    const query = String(config.query ?? "").trim();
    if (!query) {
      throw new Error("请在配置中填写检索关键词（query）");
    }
    const topK = Math.min(Math.max(Number(config.topK ?? 5) || 5, 1), 50);

    const matches = await searchLibraryItems(query, topK);

    if (matches.length === 0) {
      return { output: `# 文献库检索：${query}\n\n未命中任何记录。` };
    }

    const lines: string[] = [];
    lines.push(`# 文献库检索：${query}`);
    lines.push("");
    lines.push(`匹配 ${matches.length} 条`);
    lines.push("");
    matches.forEach((item, i) => {
      lines.push(`## ${i + 1}. ${item.title}`);
      lines.push(`**来源**: ${item.source} · **匹配度**: ${item.score}/${item.tokenCount}`);
      if (item.tags && item.tags !== "[]") {
        try {
          const tags = JSON.parse(item.tags) as string[];
          if (tags.length > 0) lines.push(`**标签**: ${tags.join(", ")}`);
        } catch { /* malformed tags, skip */ }
      }
      lines.push("");
      lines.push(item.content.slice(0, 2000) + (item.content.length > 2000 ? "\n\n…（已截断）" : ""));
      lines.push("");
    });

    return { output: lines.join("\n") };
  },
});
