import { defineNode } from "../contracts";

/**
 * Web-fetch node — downloads a URL and extracts the main text content.
 *
 * Strategy: fetch HTML, strip <script>/<style>/<nav>/<aside>/<footer>/<header>,
 * remove all tags, collapse whitespace. This is a lightweight extractor; for
 * heavier sites a future iteration can swap in @mozilla/readability.
 *
 * Config:
 *   - url: page URL
 *   - maxChars: truncate output to this many chars (default 12000)
 */
export const webFetchNode = defineNode({
  type: "web-fetch",
  category: "data",
  requiresLLM: false,
  async execute({ config, signal }) {
    const url = String(config.url ?? "").trim();
    if (!url) throw new Error("请在配置中填写 URL");
    if (!/^https?:\/\//i.test(url)) {
      throw new Error("URL 必须以 http:// 或 https:// 开头");
    }
    const maxChars = Math.min(Math.max(Number(config.maxChars ?? 12000) || 12000, 500), 60000);

    let html: string;
    let contentType = "";
    try {
      const res = await fetch(url, {
        signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; ResearchFlow/1.0; +https://researchflow.local)",
          Accept: "text/html,application/xhtml+xml,text/plain,*/*",
        },
        redirect: "follow",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      contentType = res.headers.get("content-type") ?? "";
      html = await res.text();
    } catch (err) {
      throw new Error(`抓取失败: ${(err as Error).message}`, { cause: err });
    }

    let title = "";
    let body: string;

    if (contentType.includes("text/html") || /<html[\s>]/i.test(html)) {
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch) title = decodeEntities(titleMatch[1]).trim();
      body = extractMainText(html);
    } else {
      body = html;
    }

    if (body.length > maxChars) {
      body = body.slice(0, maxChars) + "\n\n…（已截断）";
    }

    const lines: string[] = [];
    lines.push(`# ${title || url}`);
    lines.push("");
    lines.push(`**来源**: ${url}`);
    lines.push("");
    lines.push(body);
    return { output: lines.join("\n") };
  },
});

function extractMainText(html: string): string {
  // strip noise
  let out = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<aside[\s\S]*?<\/aside>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<form[\s\S]*?<\/form>/gi, " ");

  // preserve paragraph breaks
  out = out
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");

  // strip remaining tags
  out = out.replace(/<[^>]+>/g, "");
  out = decodeEntities(out);
  // collapse whitespace per line, keep blank lines as paragraph breaks
  out = out
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");
  return out.trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
