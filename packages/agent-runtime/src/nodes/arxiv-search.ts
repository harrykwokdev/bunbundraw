import { defineNode } from "../contracts";

/**
 * arXiv search node — queries the public arXiv API and returns the
 * top-N papers as a markdown-formatted list.
 *
 * Config:
 *   - query: search keywords (free text)
 *   - maxResults: number of papers to return (default 10, max 50)
 *   - sortBy: 'relevance' | 'lastUpdatedDate' | 'submittedDate' (default 'relevance')
 *
 * Output: markdown text suitable for direct consumption by analyze/summarize/ask.
 */
export const arxivSearchNode = defineNode({
  type: "arxiv-search",
  category: "data",
  requiresLLM: false,
  reuseOutput: true,
  async execute({ config, signal }) {
    const query = String(config.query ?? "").trim();
    if (!query) {
      throw new Error("请在配置中填写检索关键词（query）");
    }
    const maxResults = Math.min(Math.max(Number(config.maxResults ?? 10) || 10, 1), 50);
    const sortBy = (config.sortBy as string) ?? "relevance";

    const ids = arxivIds(query);
    const params = ids ? "id_list=" + ids.join(",") + (ids.length > 10 ? "&max_results=" + ids.length : "") : new URLSearchParams({
      search_query: /^(?:all|ti|abs|au|cat):/i.test(query) ? query : `all:${query}`,
      start: "0",
      max_results: String(maxResults),
      sortBy,
      sortOrder: "descending",
    });

    const url = `https://export.arxiv.org/api/query?${params.toString()}`;
    let xml: string;
    try {
      const timeout = AbortSignal.timeout(30_000);
      const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: "error" });
      if (res.status === 429) throw new Error("arXiv 请求频率受限，请稍后再试或复用已有结果");
      if (!res.ok) throw new Error(`arXiv 返回 ${res.status}`);
      xml = await res.text();
    } catch (err) {
      throw new Error(`arXiv 请求失败: ${(err as Error).message}`, { cause: err });
    }

    if (!/<feed\b/.test(xml)) throw new Error("arXiv 未返回有效的论文列表，请稍后重试");
    const entries = parseArxivAtom(xml);
    if (!entries.length) throw new Error("arXiv 未找到匹配论文，请检查编号或修改英文关键词");
    if (ids) {
      const version = (id: string) => id.split("/abs/").at(-1)!;
      const missing = ids.filter((id) => !entries.some((e) => version(e.id) === id || version(e.id).replace(/v\d+$/, "") === id));
      if (missing.length) throw new Error(`以下 arXiv 编号没有返回摘要：${missing.join("、")}`);
      if (entries.length !== ids.length || entries.some(e => !e.summary.trim() ||
        !ids.some(id => version(e.id) === id || version(e.id).replace(/v\d+$/, "") === id))) {
        throw new Error("检索结果与所选论文不符或缺少摘要，已停止");
      }
    }
    const md = formatAsMarkdown(query, entries);
    return { output: md };
  },
});

export function arxivIds(query: string) {
  const parts = query.trim().split(/[\s,，;；]+/).map((part) => part
    .replace(/^(?:arxiv:|https?:\/\/arxiv\.org\/(?:abs|pdf)\/)/i, "").replace(/\.pdf$/i, ""));
  if (!parts.every((part) => /^\d{4}\.\d{4,5}(?:v\d+)?$/.test(part))) return null;
  if (parts.length > 50) throw new Error("请每次最多检索 50 个 arXiv 编号");
  return [...new Set(parts)];
}

interface ArxivEntry {
  title: string;
  authors: string[];
  summary: string;
  published: string;
  link: string;
  pdfLink: string;
  id: string;
}

function parseArxivAtom(xml: string): ArxivEntry[] {
  const entries: ArxivEntry[] = [];
  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(xml)) !== null) {
    const block = match[1];
    const title = pickText(block, "title").replace(/\s+/g, " ").trim();
    const summary = pickText(block, "summary").replace(/\s+/g, " ").trim();
    const published = pickText(block, "published").trim();
    const id = pickText(block, "id").trim().replace(/^http:/, "https:");
    if (id.includes("/api/errors") || /^error$/i.test(title)) throw new Error("arXiv 拒绝了查询，请检查检索式");
    if (!title || !summary || !/^https:\/\/arxiv\.org\/abs\//.test(id)) continue;
    if (entries.some((e) => e.id === id)) continue;

    const authors: string[] = [];
    const authorRe = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g;
    let am: RegExpExecArray | null;
    while ((am = authorRe.exec(block)) !== null) {
      authors.push(am[1].trim());
    }

    let pdfLink = "";
    const linkRe = /<link\s+([^>]+?)\/>/g;
    let lm: RegExpExecArray | null;
    while ((lm = linkRe.exec(block)) !== null) {
      const attrs = lm[1];
      if (/title="pdf"/.test(attrs)) {
        const hrefMatch = attrs.match(/href="([^"]+)"/);
        if (hrefMatch) pdfLink = hrefMatch[1];
      }
    }

    entries.push({
      title,
      authors,
      summary,
      published,
      id,
      link: id,
      pdfLink: pdfLink.replace(/^http:/, "https:") || id.replace("/abs/", "/pdf/"),
    });
  }
  return entries;
}

function pickText(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`);
  const m = xml.match(re);
  if (!m) return "";
  return m[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function formatAsMarkdown(query: string, entries: ArxivEntry[]): string {
  const lines: string[] = [];
  lines.push(`# arXiv 检索：${query}`);
  lines.push("");
  lines.push(`共 ${entries.length} 篇`);
  lines.push("");
  entries.forEach((e, i) => {
    lines.push(`## ${i + 1}. ${e.title}`);
    if (e.authors.length > 0) {
      lines.push(`**作者**: ${e.authors.slice(0, 6).join(", ")}${e.authors.length > 6 ? " 等" : ""}`);
    }
    if (e.published) lines.push(`**发布**: ${e.published.slice(0, 10)}`);
    if (e.link) lines.push(`**链接**: ${e.link}`);
    if (e.pdfLink) lines.push(`**PDF**: ${e.pdfLink}`);
    lines.push("");
    if (e.summary) {
      lines.push(e.summary);
      lines.push("");
    }
  });
  return lines.join("\n");
}
