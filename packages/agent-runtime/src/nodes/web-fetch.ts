import { defineNode } from "../contracts";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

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
  reuseOutput: true,
  async execute({ config, signal }) {
    const url = String(config.url ?? "").trim();
    if (!url) throw new Error("请在配置中填写 URL");
    const maxChars = Math.min(Math.max(Number(config.maxChars ?? 12000) || 12000, 500), 60000);

    let html: string;
    let contentType = "";
    try {
      const res = await fetchPublicUrl(url, signal);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      contentType = res.headers.get("content-type") ?? "";
      html = await readLimitedText(res, MAX_RESPONSE_BYTES);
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

function isPrivateAddress(address: string): boolean {
  if (address.includes("%")) address = address.split("%", 1)[0];

  if (isIP(address) === 4) {
    const parts = address.split(".").map(Number);
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (isIP(address) === 6) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith("::ffff:")) {
      return isPrivateAddress(normalized.slice(7));
    }
    return (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      /^fe[89ab]/.test(normalized) ||
      normalized.startsWith("ff")
    );
  }

  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("URL 格式无效");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL 必须以 http:// 或 https:// 开头");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL 不允许包含用户名或密码");
  }

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("不允许访问本机或内部网络地址");
  }

  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("不允许访问本机或内部网络地址");
  }

  return parsed;
}

async function fetchPublicUrl(rawUrl: string, signal?: AbortSignal): Promise<Response> {
  let currentUrl = rawUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const response = await fetch(safeUrl, {
      signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; ResearchFlow/1.0; +https://researchflow.local)",
        Accept: "text/html,application/xhtml+xml,text/plain,*/*",
      },
      redirect: "manual",
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;

    const location = response.headers.get("location");
    if (!location) throw new Error("重定向响应缺少 Location");
    if (redirects === MAX_REDIRECTS) throw new Error("重定向次数过多");
    currentUrl = new URL(location, safeUrl).toString();
  }
  throw new Error("重定向次数过多");
}

async function readLimitedText(response: Response, limit: number): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > limit) throw new Error("网页响应超过 5MB 限制");
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error("网页响应超过 5MB 限制");
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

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
