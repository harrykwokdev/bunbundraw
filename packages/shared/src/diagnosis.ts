import { contentStamp } from './evidence';
import { hasResult, type NodeRecord } from './execution';
import type { EvidenceReview, ResearchProposal } from './validators';

type Source = { id: string; type: string; status: string | null; outputData: unknown; config?: unknown };

export function isOriginalSource(node: Source) {
  if (!hasResult(node)) return false;
  // Generated ideas and planner notes also use text-input shapes.
  if (node.type === 'text-input') {
    const config = typeof node.config === 'string' ? JSON.parse(node.config || '{}') : node.config;
    return !config?._parentId && config?._ideaIndex == null && config?._planNodeId == null;
  }
  return ['pdf-input', 'arxiv-search', 'web-fetch'].includes(node.type);
}

// Compare the selected records on both sides of the request without posting documents twice.
// This detects stale canvas state. Authorization still comes from the explicit workflow/ID selection.
export function diagnosisSnapshot(nodes: Source[]) {
  return contentStamp(JSON.stringify(nodes.map(n => [n.id, n.type, n.status, contentStamp(String(n.outputData))])));
}

export type Diagnosis = {
  proposal?: ResearchProposal;
  kind: 'sufficient' | 'insufficient' | 'review' | 'reuse' | 'search';
  summary: string;
  gap: string;
  paper?: string;
  omitted: number;
  claims: (EvidenceReview['claims'][number] & {
    nodeId: string;
    label: string;
    page?: number;
    url?: string;
    excerpted?: boolean;
  })[];
};

export interface BranchEvent {
  type: 'branch';
  revision: number;
  nodes: NodeRecord[];
  connections: { id: string; sourceNodeId: string; targetNodeId: string; sourcePort: string; targetPort: string }[];
}

type Box = { x: number; y: number; w: number; h: number };

// Reserve space for full-size persisted shapes, even when the preview is compact.
export function proposalBoxes(nodes: Box[], answer: Box, kind?: Diagnosis['kind']) {
  if (kind !== 'search' && kind !== 'reuse') return [];
  const boxes = [{ x: answer.x, y: answer.y - 250, w: 240, h: 180 }];
  if (kind === 'search') boxes.push({ ...boxes[0], x: answer.x - 320, w: 200, h: 120 });
  for (const n of [...nodes].sort((a, b) => b.y - a.y)) {
    if (boxes.some(b => b.x < n.x + n.w + 28 && b.x + b.w + 28 > n.x &&
      b.y < n.y + n.h + 46 && b.y + b.h + 46 > n.y)) {
      for (const box of boxes) box.y = n.y - 250;
    }
  }
  return boxes;
}
