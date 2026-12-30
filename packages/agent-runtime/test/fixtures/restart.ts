// Launched in an isolated Bun process with a disposable SQLite file by restart.test.ts.
import { getDb, nodes, workflows } from '@researchflow/db';
import { diagnosisSnapshot } from '@researchflow/shared';
import { diagnoseAnswer, executeProposal, listRounds, recoverInterruptedRuns } from '../../src';
import { cases, continuationFixture } from './continuation';
import { syncWorkflowGraph } from '../../src/services/graph-sync';

if (!process.env.DATABASE_URL?.includes('researchflow-restart-')) throw new Error('Missing isolated database');
const workflowId = 'restart';
const { answer, sources, graph, allowedPaper } = continuationFixture(cases[1], workflowId);
const db = getDb();
const mode = process.argv[2];
let calls = 0;
const draft = '开放域问答 [1]。BEIR 评测了 10 个系统 [2]。' +
  '<evidence>[{"id":1,"quote":"top-20 passage retrieval accuracy"},{"id":2,"quote":"18 publicly available datasets"}]</evidence>';
globalThis.fetch = Object.assign(async () => {
  calls++;
  if (mode === 'resume') throw new Error('Recovery attempted a request');
  if (calls === Number(mode)) process.exit(71);
  if (calls === 2) return new Response('<feed><entry><id>https://arxiv.org/abs/' + allowedPaper +
    '</id><title>BEIR</title><summary>18 publicly available datasets</summary></entry></feed>');
  const content = calls === 1 ? JSON.stringify(cases[1].reply) : draft;
  const frame = { id: 'fixture', model: 'fixture', created: 1, object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }] };
  return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
}, { preconnect: fetch.preconnect });

if (mode === 'resume') {
  const changed = recoverInterruptedRuns();
  const repeated = recoverInterruptedRuns();
  const rounds = listRounds(workflowId, answer.id);
  const records = db.select().from(nodes).all();
  const plan = rounds[0].diagnosis?.proposal;
  const status = (id?: string) => records.find(n => n.id === id);
  console.log(JSON.stringify({ calls, changed, repeated, count: rounds.length, outcome: rounds[0].outcome,
    spent: rounds[0].calls, last: rounds[0].steps.at(-1), endedAt: rounds[0].endedAt,
    search: status(plan?.search?.id)?.status, answer: status(plan?.answer.id)?.status,
    retained: status(plan?.answer.id)?.outputData?.startsWith('开放域问答'),
    original: status(answer.id)?.outputData === answer.outputData }));
} else {
  db.insert(workflows).values({ id: workflowId }).run();
  await syncWorkflowGraph({ workflowId, canvasState: {}, ...graph });
  const request = { workflowId, nodeId: answer.id, sourceIds: sources.map(s => s.id), allowedPaper,
    question: cases[1].goal, snapshot: diagnosisSnapshot([answer, ...sources]),
    llmSettings: { provider: 'openai' as const, model: 'fixture', apiKey: 'local', baseUrl: 'https://model.invalid/v1' } };
  const { signal } = new AbortController();
  const { proposal } = await diagnoseAnswer(request, signal);
  await executeProposal({ ...request, proposal: proposal!, runId: crypto.randomUUID() }, signal, {
    branch() {}, node() {}, chunk() {}, review() {},
  });
  throw new Error('Expected the process to stop during an HTTP request');
}
