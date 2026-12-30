import { defineNode } from "../contracts";
import { getInputs } from "../helpers";
import { createLibraryItem } from "../services/library";

/**
 * library-save — persist upstream content into the cross-workflow library.
 *
 * One library item is created per upstream input. Heuristics:
 *   - title: first non-empty markdown H1 (`# ...`) or first line, truncated.
 *   - source: `node:<upstream-node-id>` (so deduping is per-source).
 *   - tags: from config.tags (string[]).
 *
 * Config:
 *   - tags?: string[]   — applied to every saved item
 *   - prefix?: string   — optional title prefix
 *
 * Output: markdown summary listing saved item ids.
 */
export const librarySaveNode = defineNode({
  type: "library-save",
  category: "function",
  requiresLLM: false,
  async execute(ctx) {
    const inputs = getInputs(ctx);
    const tags = Array.isArray(ctx.config.tags) ? (ctx.config.tags as string[]) : [];
    const prefix = typeof ctx.config.prefix === "string" ? ctx.config.prefix : "";

    const saved: { id: string; title: string }[] = [];

    for (const input of inputs) {
      const content = input.content.trim();
      if (!content) continue;
      const title = (prefix ? prefix + " · " : "") + deriveTitle(content);
      const item = await createLibraryItem({
        workflowId: ctx.node.workflowId,
        source: `node:${input.source}`,
        title,
        content,
        tags,
        metadata: { upstreamType: input.type },
      });
      saved.push({ id: item.id, title });
    }

    const lines: string[] = [];
    lines.push(`# 已存入文献库`);
    lines.push("");
    lines.push(`共保存 ${saved.length} 条记录${tags.length > 0 ? `，标签：${tags.join(", ")}` : ""}`);
    lines.push("");
    for (const s of saved) {
      lines.push(`- \`${s.id.slice(0, 8)}\` — ${s.title}`);
    }
    return { output: lines.join("\n") };
  },
});

function deriveTitle(content: string): string {
  const h1 = content.match(/^#{1,6}[ \t]+(.+)$/m);
  if (h1) return h1[1].trim().slice(0, 120);
  const firstLine = content.split(/\n/).map((l) => l.trim()).find((l) => l.length > 0);
  return (firstLine ?? "Untitled").slice(0, 120);
}
