import {
  aggregateInputs, citationIds, evidenceFocus, fingerprint, researchMaterials, traceEvidence, truncateInputs,
  contentStamp, reviewStamp, savedReviewSchema, type SavedReview, type EvidenceTrace, type EvidenceItem,
} from '@researchflow/shared';
import { nodeTitle } from './canvas-agent';
import type { WorkflowNode } from '../store/workflow-store';

interface Source extends EvidenceItem {
  quotes: string[];
  used: boolean;
  rejected: boolean;
}

export type Sources = {
  items: Source[];
  missing: number[];
  omitted: number;
  changed?: boolean;
  review?: SavedReview;
  difference?: { before: string; after: string };
};

const empty: Sources = { items: [], missing: [], omitted: 0 };

export function resolveSources(node: WorkflowNode, inputs: WorkflowNode[], previous?: WorkflowNode): Sources {
  const ids = node.config._sourceIds;
  if (!['ask', 'analyze', 'summarize'].includes(node.type) || node.status !== 'done' || !Array.isArray(ids)) return empty;
  const changed = { ...empty, changed: true };
  if (ids.length !== inputs.length || new Set(ids).size !== ids.length) return changed;
  const ordered = ids.map((id) => inputs.find((input) => input.id === id)).filter((n) => !!n);
  if (ordered.length !== ids.length || ordered.some((n) => n.status !== 'done' || !n.outputData)) return changed;

  const upstream = ordered.map((n) => ({ nodeId: n.id, nodeType: n.type, data: n.outputData }));
  const output = String(node.outputData ?? '');
  const used = citationIds(output);
  const trace = node.config._evidence as EvidenceTrace | undefined;
  let parts: EvidenceItem[];
  let omitted = 0;
  if (trace) {
    if (trace.version !== 1 || !Array.isArray(trace.fingerprints)) return changed;
    const reconstructed = researchMaterials(upstream, evidenceFocus(node.config));
    parts = reconstructed.items;
    omitted = reconstructed.omitted;
    if (parts.length !== trace.fingerprints.length ||
        parts.some((item, i) => fingerprint(item) !== trace.fingerprints[i])) return changed;
  } else {
    // Before per-paper numbering we cited one whole input per connected card.
    const raw = aggregateInputs(upstream);
    parts = truncateInputs(raw).map((item, i) => ({
      ...item, kind: '提供的文本', title: nodeTitle(ordered[i]), excerpted: item.content !== raw[i].content,
    }));
  }
  const checked = traceEvidence(parts, omitted, output, trace?.quotes);
  const items = parts.map((item, i): Source => {
    const source = ordered.find((n) => n.id === item.source)!;
    const path = (source.inputData as { filePath?: string } | null)?.filePath;
    const pdf = item.page && typeof path === 'string' && /^[\w.-]+\.pdf$/i.test(path)
      ? '/api/files/' + encodeURIComponent(path) + '#page=' + item.page : undefined;
    return {
      ...item, title: item.title || nodeTitle(source), url: pdf || item.url,
      quotes: checked.quotes.filter((q) => q.id === i + 1).map((q) => q.quote),
      used: used.includes(i + 1),
      rejected: checked.rejected.includes(i + 1) || (Array.isArray(trace?.rejected) && trace.rejected.includes(i + 1)),
    };
  });
  const result: Sources = { items, omitted, missing: used.filter((id) => !items[id - 1]) };
  if (node.config._review) {
    const saved = savedReviewSchema.safeParse(node.config._review);
    if (!trace || !saved.success || saved.data.stamp !== reviewStamp(String(node.config.question), output, trace, ordered)) return changed;
    result.review = saved.data;
    const before = String(previous?.outputData || '');
    if (previous?.status === 'done' && contentStamp(before) === saved.data.previousStamp) {
      const split = (text: string) => text.split(/(?<=[。？！])|\n/).map(s => s.trim()).filter(Boolean);
      const oldLines = split(before), newLines = split(output);
      const delta = (lines: string[], other: Set<string>) => lines.filter(line => !other.has(line)).join('\n');
      result.difference = { before: delta(oldLines, new Set(newLines)), after: delta(newLines, new Set(oldLines)) };
    }
  }
  return result;
}
