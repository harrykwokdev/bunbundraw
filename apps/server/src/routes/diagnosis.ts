import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { diagnoseAnswer, DiagnosisError, declineProposal, executeProposal, listRounds, RunCancelledError } from '@researchflow/agent-runtime';
import { diagnosisRequestSchema, declineSchema, confirmationSchema } from '@researchflow/shared';
import { rateLimitMiddleware } from '../middleware/rate-limit';
import { parseJsonBody } from '../http/json';

export const diagnosisRouter = new Hono();

diagnosisRouter.get('/rounds/:workflowId/:nodeId', c =>
  c.json(listRounds(c.req.param('workflowId'), c.req.param('nodeId'))));

diagnosisRouter.post('/confirm', rateLimitMiddleware(10, 60_000), async c => {
  const parsed = await parseJsonBody(c, confirmationSchema);
  if (!parsed.ok) return parsed.response;
  const controller = new AbortController();
  const signal = AbortSignal.any([c.req.raw.signal, controller.signal]);
  // Open SSE only after the transaction succeeds, so a stale approval returns HTTP 409.
  const initial: unknown[] = [];
  let emit: (event: unknown) => void = event => initial.push(event);
  let execution: ReturnType<typeof executeProposal>;
  try {
    execution = executeProposal(parsed.data, signal, {
      branch: event => emit(event), node: event => emit(event), review: event => emit(event),
      chunk: (nodeId, text) => emit({ type: 'chunk', nodeId, text }),
    });
  } catch (e) {
    if (e instanceof DiagnosisError) return c.json({ error: e.message }, 409);
    return c.json({ error: '无法追加分支，原画布已保留' }, 409);
  }
  return streamSSE(c, async stream => {
    stream.onAbort(() => controller.abort());
    let sequence = 0;
    const send = (event: unknown) => stream.writeSSE({ data: JSON.stringify({
      ...event as object, runId: parsed.data.runId, sequence: ++sequence,
    }) });
    emit = event => { void send(event); };
    initial.forEach(emit);
    try {
      const { status, completedNodeIds, failedNodeIds, blockedNodeIds, error } = await execution;
      await send({ type: status === 'success' ? 'done' : status === 'partial' ? 'partial' : 'error',
        status, completedNodeIds, failedNodeIds, blockedNodeIds, error });
    } catch (e) {
      if (e instanceof RunCancelledError) await send({ type: 'cancelled', ...e.summary });
      else await send({ type: 'error', status: 'failed', error: e instanceof DiagnosisError ? e.message : '执行中断，请检查已追加的分支',
        completedNodeIds: [], failedNodeIds: [], blockedNodeIds: [] });
    } finally {
      await stream.writeSSE({ data: '[DONE]' });
    }
  });
});

diagnosisRouter.post('/decline', async c => {
  const parsed = await parseJsonBody(c, declineSchema);
  if (!parsed.ok) return parsed.response;
  return c.json({ declined: declineProposal(parsed.data.workflowId, parsed.data.proposalId) });
});

diagnosisRouter.post('/', rateLimitMiddleware(10, 60_000), async c => {
  const parsed = await parseJsonBody(c, diagnosisRequestSchema);
  if (!parsed.ok) return parsed.response;
  try {
    return c.json(await diagnoseAnswer(parsed.data, c.req.raw.signal));
  } catch (e) {
    if (c.req.raw.signal.aborted) return Response.json({ error: '诊断已取消' }, { status: 499 });
    if (e instanceof DiagnosisError) return c.json({ error: e.message }, 409);
    return c.json({ error: '模型诊断失败，请检查连接和响应时间。未自动重试。' }, 502);
  }
});
