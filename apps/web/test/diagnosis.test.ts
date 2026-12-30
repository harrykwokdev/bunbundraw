import { describe, expect, it } from 'bun:test';
import { isOriginalSource, proposalBoxes } from '@researchflow/shared';

describe('continuation preview', () => {
  const answer = { x: 320, y: 420, w: 240, h: 180 };
  const nodes = [answer, { x: 0, y: 200, w: 240, h: 140 }, { x: 310, y: 0, w: 200, h: 140 }];
  it('leaves no branch when the review stops or the scope is reopened', () => {
    for (const kind of ['review', 'insufficient', 'sufficient', undefined] as const) {
      expect(proposalBoxes(nodes, answer, kind)).toEqual([]);
    }
  });
  it('reserves only the proposed boxes without covering or moving existing cards', () => {
    const before = structuredClone(nodes);
    for (const kind of ['reuse', 'search'] as const) {
      const boxes = proposalBoxes(nodes, answer, kind);
      expect(boxes).toHaveLength(kind === 'search' ? 2 : 1);
      for (const b of boxes) for (const n of nodes) {
        expect(b.x >= n.x + n.w || b.x + b.w <= n.x || b.y >= n.y + n.h || b.y + b.h <= n.y).toBe(true);
      }
    }
    expect(nodes).toEqual(before);
  });
  it('excludes stale outputs and generated text from the original material picker', () => {
    const source = { id: 'a', type: 'text-input', outputData: 'example', status: 'done' };
    expect(isOriginalSource(source)).toBe(true);
    expect(isOriginalSource({ ...source, config: { _ideaIndex: 0 } })).toBe(false);
    expect(isOriginalSource({ ...source, config: JSON.stringify({ _parentId: 'plan' }) })).toBe(false);
    expect(isOriginalSource({ ...source, status: 'stale' })).toBe(false);
    expect(isOriginalSource({ ...source, type: 'summarize' })).toBe(false);
  });
});
