import { expect, it } from 'bun:test';
import { demoGraph } from '../src/lib/demo-graph';
import { resolveSources } from '../src/lib/evidence';
import type { WorkflowNode } from '../src/store/workflow-store';

it('binds both demo citations to the selected paper versions and detects edited inputs', () => {
  const { nodes, connections, answerId } = demoGraph('static');
  const [dpr, beir, answer] = nodes.map((n): WorkflowNode => ({
    ...n, x: n.positionX, y: n.positionY, w: 200, h: 120,
    status: 'done', config: JSON.parse(n.config), errorMessage: undefined,
  }));
  expect(answer.id).toBe(answerId);
  expect(connections.map(c => [c.sourceNodeId, c.targetNodeId])).toEqual([[dpr.id, answerId], [beir.id, answerId]]);
  const evidence = resolveSources(answer, [beir, dpr]);
  expect(evidence.missing).toEqual([]);
  expect(evidence.items.map(i => i.url)).toEqual(['https://arxiv.org/abs/2004.04906v3', 'https://arxiv.org/abs/2104.08663v4']);
  for (const item of evidence.items) {
    expect(item.used && !item.rejected).toBe(true);
    expect(item.quotes).toHaveLength(1);
    expect(item.content).toContain(item.quotes[0]);
  }
  expect(resolveSources(answer, [dpr, { ...beir, outputData: 'updated' }]).changed).toBe(true);
});
