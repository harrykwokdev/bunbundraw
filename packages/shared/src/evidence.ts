import { aggregateInputs, truncateInputs, type InputItem } from './materials';

export interface EvidenceItem extends InputItem {
  kind: 'arXiv 摘要' | 'PDF' | '文献库记录' | '网页' | '提供的文本' | '上游模型输出' | '检索无结果';
  title: string;
  url?: string;
  page?: number;
  excerpted?: boolean;
  range?: { start: number; end: number; total: number };
}

type Raw = { nodeId: string; nodeType: string; data: unknown };
export type Quote = { id: number; quote: string };
export type EvidenceTrace = {
  version: 1;
  fingerprints: string[];
  quotes: Quote[];
  rejected: number[];
  omitted: number;
};

function parts(source: Raw): EvidenceItem[] {
  const [item] = aggregateInputs([source]);
  const { type, content } = item;
  if (type === 'arxiv-search' || type === 'library-search') {
    const papers = content.split(/^## (?=\d+\. )/m).slice(1);
    if (papers.length) return papers.map((paper) => {
      const title = paper.split('\n', 1)[0].replace(/^\d+\. /, '');
      const link = paper.match(/^\*\*链接\*\*:\s*https?:\/\/arxiv\.org\/abs\/([\w./-]+)/m)?.[1];
      return {
        ...item, title, kind: type === 'arxiv-search' ? 'arXiv 摘要' : '文献库记录',
        content: paper.replace(/^\d+\. /, '').trim(),
        url: type === 'arxiv-search' && link ? 'https://arxiv.org/abs/' + link : undefined,
      };
    });
    const empty = /未找到匹配论文|未命中任何记录/.test(content);
    return [{ ...item, title: '', kind: empty ? '检索无结果' : type === 'arxiv-search' ? 'arXiv 摘要' : '文献库记录' }];
  }
  if (type === 'pdf-input') {
    try {
      const pdf = JSON.parse(String(source.data));
      const offsets = pdf.pageOffsets;
      const text = pdf.content;
      if (typeof text === 'string' && Array.isArray(offsets) && offsets[0] === 0 &&
          offsets.every((v, i) => Number.isSafeInteger(v) && v >= 0 && v <= text.length && (!i || v >= offsets[i-1]))) {
        const pages = offsets.map((start, i) => ({
          ...item, title: String(pdf.fileName || 'PDF'), kind: 'PDF' as const, page: i + 1,
          content: text.slice(start, offsets[i + 1]).trim(),
        })).filter((page) => page.content);
        if (pages.length) return pages;
      }
    } catch { /* Legacy PDFs carry plain text without page boundaries. */ }
    return [{ ...item, title: '', kind: 'PDF' }];
  }
  if (type === 'web-fetch') {
    const url = content.match(/^\*\*来源\*\*:\s*(https?:\/\/[^\s]+)/m)?.[1];
    return [{ ...item, title: content.split('\n')[0].replace(/^# /, ''), kind: '网页', url }];
  }
  return [{ ...item, title: '', kind: type === 'text-input' ? '提供的文本' : '上游模型输出' }];
}

export function evidenceFocus(config: Record<string, unknown>) {
  return [config.question, config._purpose, config.focus].filter((v) => typeof v === 'string').join(' ');
}

/** Rank long PDFs using the actual research question. Keep page 1 and reserve room for each input. */
export function researchMaterials(raw: readonly Raw[], focus: string) {
  const words = Array.from(new Set(focus.toLowerCase().match(/[a-z0-9-]{3,}|[\u4e00-\u9fff]{2,4}/g))).slice(0, 64);
  const groups = raw.map((source) => {
    const items = parts(source);
    if (source.nodeType !== 'pdf-input' || items.length < 3) return items;
    const ranked = items.slice(1).map((item) => {
      const text = item.content.toLowerCase();
      return { item, score: words.filter((word) => text.includes(word)).length };
    }).sort((a, b) => b.score - a.score);
    return [items[0], ...ranked.map((r) => r.item)];
  });
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  const selected: EvidenceItem[] = [];
  // Round-robin prevents a single large upload from evicting all other papers.
  const limit = Math.min(total, Math.max(24, groups.length));
  for (let i = 0; selected.length < limit; i++) {
    for (const group of groups) {
      if (group[i] && selected.length < limit) selected.push(group[i]);
    }
  }
  const order = new Map(raw.map((s,i) => [s.nodeId, i]));
  selected.sort((a,b) => order.get(a.source)! - order.get(b.source)! || (a.page ?? 0) - (b.page ?? 0));
  const clipped = truncateInputs(selected);
  const items = selected.map((item, i) => {
    const content = clipped[i].content;
    const excerpted = item.content !== content || /…（已截断）$/.test(item.content);
    // Offsets are relative to this decoded paper or page. Do not count the display-only suffix.
    const prefix = excerpted ? content.replace(/\n?…（已(?:节选|截断)）$/, '') : content;
    const range = item.content.startsWith(prefix)
      ? { start: 0, end: prefix.length, total: item.content.length } : undefined;
    return { ...item, content, excerpted, range };
  });
  return { items, omitted: total - items.length };
}

export function evidenceLabel(item: EvidenceItem) {
  return [item.kind, item.title, item.page && '第 ' + item.page + ' 页', item.excerpted && '节选'].filter(Boolean).join(' · ');
}

// Detect accidental changes across saves, imports and future excerpt algorithm revisions.
// This is a local change detector, not a proof of authenticity.
export function fingerprint(item: EvidenceItem) {
  return contentStamp(evidenceLabel(item) + '\n' + item.content);
}

export function contentStamp(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return value.length + '-' + (hash >>> 0).toString(16);
}

export function citationIds(text: string) {
  return Array.from(new Set(Array.from(text.matchAll(/\[(\d{1,4})\](?!\()/g), (match) => Number(match[1]))));
}

export function normalizeQuote(text: string) {
  return text.replace(/\s+/gu, ' ').trim();
}

/** A match proves the span occurs in this input. It cannot establish that a claim follows from it. */
export function traceEvidence(items: EvidenceItem[], omitted: number, output: string, proposed: unknown): EvidenceTrace {
  const quotes: Quote[] = [];
  const ids = citationIds(output);
  const rejected = new Set(ids.filter((id) => !items[id - 1] || items[id - 1].kind === '检索无结果'));
  if (Array.isArray(proposed)) {
    for (const entry of proposed.slice(0, 100)) {
      const id = Number(entry?.id);
      if (!ids.includes(id)) continue;
      const item = items[id - 1];
      const quote = typeof entry.quote === 'string' ? normalizeQuote(entry.quote) : '';
      if (!item || item.kind === '检索无结果' || quote.length < 8 || quote.length > 240 ||
          !normalizeQuote(item.content).includes(quote)) {
        rejected.add(id);
        continue;
      }
      if (!quotes.some((q) => q.id === id && q.quote === quote)) quotes.push({ id, quote });
    }
  }
  return { version: 1, fingerprints: items.map(fingerprint), quotes, rejected: [...rejected], omitted };
}
