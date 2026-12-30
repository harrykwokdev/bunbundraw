import { canConnect, getModule, hasResult } from '@researchflow/shared';
import type { WorkflowNode } from '../store/workflow-store';

export interface AgentRequest {
  prompt: string;
  modelId?: string;
  sources: WorkflowNode[];
}

export function nodeTitle(node: WorkflowNode) {
  const cfg = node.config;
  const data = node.inputData as { fileName?: string; text?: string } | null;
  const value = cfg._label || cfg.question || cfg.query || cfg.goal || cfg.url || data?.fileName ||
    data?.text || (typeof node.inputData === 'string' ? node.inputData : '');
  return String(value || getModule(node.type).label).trim().split('\n')[0].slice(0, 80);
}

export function canAskAbout(node: WorkflowNode) {
  const out = getModule(node.type).outputType;
  if (!out || !canConnect(out, 'ask') || node.status === 'uploading') return false;
  if (node.type === 'text-input') {
    const input = node.inputData;
    const value = typeof input === 'string' ? input : (input as { text?: string } | null)?.text;
    return typeof value === 'string' && !!value.trim();
  }
  if (node.type === 'pdf-input' && node.status === 'done') return true;
  return hasResult(node);
}

export function positionForAgent(
  nodes: WorkflowNode[], sources: WorkflowNode[], center: { x: number; y: number },
) {
  if (!nodes.length) return { x: center.x - 120, y: center.y - 90 };
  if (!sources.length) {
    return { x: center.x - 120, y: Math.max(...nodes.map((n) => n.y + n.h)) + 320 };
  }
  const x = Math.max(...sources.map((n) => n.x + n.w)) + 92;
  let y = sources.reduce((sum, n) => sum + n.y + n.h / 2, 0) / sources.length - 90;
  const column = nodes.filter((n) => n.x < x + 272 && n.x + n.w > x - 32).sort((a,b) => a.y - b.y);
  for (const n of column) {
    if (n.y < y + 212 && n.y + n.h > y - 32) y = n.y + n.h + 36;
  }
  return { x, y };
}
