process.env.DATABASE_URL = ':memory:';

import { describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { confirmationSchema, diagnosisSnapshot, type DiagnosisRequest } from '@researchflow/shared';
import { cases, continuationFixture } from './fixtures/continuation';

const { getDb, workflows, researchProposals, nodes, connections } = await import('@researchflow/db');
const { syncWorkflowGraph } = await import('../src/services/graph-sync');
const { workflowIsRunning } = await import('../src/services/run-state');
const { consumeProposal, declineProposal, loadSelection, finishDiagnosis } = await import('../src/services/proposals');
const { branchPermit } = await import('../src/services/execute-proposal');

async function setup() {
  const workflowId = crypto.randomUUID();
  const { graph, answer, sources, allowedPaper } = continuationFixture(cases[1], workflowId);
  getDb().insert(workflows).values({ id: workflowId }).run();
  await syncWorkflowGraph({ workflowId, canvasState: {}, ...graph });
  const request: DiagnosisRequest = {
    workflowId, allowedPaper, nodeId: answer.id, question: cases[1].goal, sourceIds: sources.map(n => n.id),
    snapshot: diagnosisSnapshot([answer, ...sources]), modelConfigId: 'chosen',
    llmSettings: { provider: 'openai', model: 'fixture', apiKey: 'not-a-real-key', baseUrl: 'https://model.invalid/token-test' },
  };
  const { proposal } = finishDiagnosis(request, loadSelection(request).version,
    { kind: 'search', paper: allowedPaper, summary: '', gap: 'gap', claims: [], omitted: 0 });
  const record = () => getDb().select().from(researchProposals).where(eq(researchProposals.id, proposal!.id)).get()!;
  return { request: confirmationSchema.parse({ ...request, proposal, runId: crypto.randomUUID() }), record };
}

describe('frozen continuation proposals', () => {
  it('checks the exact approved step, order, parameters and remaining allowance on every dispatch', async () => {
    const { request } = await setup();
    const { search, answer } = request.proposal;
    const planned = getDb().insert(nodes).values([
      { workflowId: request.workflowId, id: search!.id, type: 'arxiv-search', positionX: search!.x, positionY: search!.y,
        config: JSON.stringify({ query: search!.paper, maxResults: 1 }) },
      { workflowId: request.workflowId, id: answer.id, type: 'ask', positionX: answer.x, positionY: answer.y,
        config: JSON.stringify({ question: request.question, _modelVersion: request.llmSettings.model }) },
    ]).returning().all();
    const allow = branchPermit(request, planned);
    expect(allow(request.nodeId)).toBe(false);
    expect(allow(answer.id)).toBe(false);
    expect(allow(search!.id)).toBe(true);
    expect(allow(search!.id)).toBe(false);
    expect(allow(answer.id)).toBe(true);
    expect(allow(answer.id)).toBe(false);
    const depleted = { ...request.proposal, budget: { ...request.proposal.budget, searches: 0 as const } };
    expect(branchPermit({ ...request, proposal: depleted }, planned)(search!.id)).toBe(false);
    const altered = branchPermit(request, planned);
    getDb().update(nodes).set({ config: '{"query":"other"}' }).where(eq(nodes.id, search!.id)).run();
    expect(altered(search!.id)).toBe(false);
  });

  it('keeps no credential, endpoint, or lock while waiting and consumes once', async () => {
    const { request, record } = await setup();
    expect(record().manifest).not.toContain(request.llmSettings.apiKey);
    expect(record().manifest).not.toContain(request.llmSettings.baseUrl!);
    expect(workflowIsRunning(request.workflowId)).toBe(false);
    expect(consumeProposal(request, () => 'committed')).toBe('committed');
    expect(record()).toMatchObject({ status: 'used', runId: request.runId });
    expect(() => consumeProposal({ ...request, runId: crypto.randomUUID() }, () => {})).toThrow('已处理');
  });
  it('rolls back on a failed append and rejects a declined proposal', async () => {
    const { request, record } = await setup();
    expect(() => consumeProposal(request, () => { throw new Error('append failed'); })).toThrow('append failed');
    expect(record().status).toBe('pending');
    expect(declineProposal(request.workflowId, request.proposal.id)).toBe(true);
    expect(() => consumeProposal(request, () => {})).toThrow();
    expect(record().status).toBe('declined');
  });
  it('binds selection, question, model, endpoint, permitted paper, budget and exact proposed layout', async () => {
    const { request, record } = await setup();
    const { llmSettings, proposal } = request;
    for (const diff of [
      { question: 'other' }, { workflowId: 'other' }, { modelConfigId: 'other' },
      { llmSettings: { ...llmSettings, model: 'other' } }, { llmSettings: { ...llmSettings, baseUrl: 'https://other.invalid' } },
      { allowedPaper: '2401.23456' }, { sourceIds: [request.nodeId] },
      { proposal: { ...proposal, answer: { ...proposal.answer, x: 12 } } },
      { proposal: { ...proposal, budget: { ...proposal.budget, searches: 0 as const } } },
    ]) expect(() => consumeProposal({ ...request, ...diff }, () => {})).toThrow();
    expect(record().status).toBe('pending');
  });
  it('re-reads the original question, wiring and input data before committing', async () => {
    for (const changed of ['answer', 'edge', 'source']) {
      const { request } = await setup();
      if (changed === 'edge') getDb().delete(connections).where(eq(connections.workflowId, request.workflowId)).run();
      else if (changed === 'answer') getDb().update(nodes).set({ config: '{"question":"updated"}' }).where(eq(nodes.id, request.nodeId)).run();
      else getDb().update(nodes).set({ outputData: 'updated' }).where(eq(nodes.id, request.sourceIds[0])).run();
      expect(() => consumeProposal(request, () => {})).toThrow();
    }
  });
});
