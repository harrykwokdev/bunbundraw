import { describe, expect, it, mock } from 'bun:test';
import { researchMaterials } from '@researchflow/shared';
import { nextStep } from '../src/continuation';
import { beirId, cases, continuationFixture } from './fixtures/continuation';

describe('read-only continuation choices', () => {
  for (const sample of cases) it(sample.id + ' → ' + sample.expected, async () => {
    const { graph, sources, allowedPaper } = continuationFixture(sample);
    const before = structuredClone(graph);
    const readModel = mock(async () => sample.reply);
    const { items } = researchMaterials(sources.map(n => ({ nodeId: n.id, nodeType: n.type, data: n.outputData })), sample.goal);
    const step = nextStep(await readModel(), items, allowedPaper);
    expect(step.kind).toBe(sample.expected);
    expect('paper' in step ? step.paper : undefined).toBe(sample.id === 'AC-02' ? beirId : undefined);
    expect(readModel).toHaveBeenCalledTimes(1);
    expect(graph).toEqual(before);
    expect(graph.nodes.find(n => n.type === 'library-save')?.status).toBe('idle');
  });
});
