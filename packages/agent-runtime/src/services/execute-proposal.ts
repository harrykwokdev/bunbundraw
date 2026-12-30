import { and, eq, sql } from 'drizzle-orm';
import { connections, getDb, nodes, workflows } from '@researchflow/db';
import {
  executionGraph, modelConnection, type BranchEvent, type Confirmation, type NodeEvent, type NodeRecord, type ReviewEvent,
} from '@researchflow/shared';
import { executeFromNode, RunCancelledError } from '../engine';
import { validateGraph } from './graph-sync';
import { consumeProposal, DiagnosisError, type Transaction } from './proposals';
import { finalizeRun, workflowIsRunning } from './run-state';
import { readDraft, reviewDraft } from './review';
import { approveRound, closeRound, expireWaiting, finishStage, startStage } from './rounds';

function appendBranch(tx: Transaction, request: Confirmation) {
  const { workflowId, proposal, question, nodeId, sourceIds, modelConfigId, llmSettings } = request;
  const { search, answer } = proposal;
  const added: NodeRecord[] = [];
  function create(place: typeof answer, type: string, config: object) {
    added.push({
      workflowId, id: place.id, positionX: place.x, positionY: place.y, type, config: JSON.stringify(config),
      inputData: '""', outputData: null, status: 'idle', errorMessage: null,
    });
  }
  if (search) create(search, 'arxiv-search', { query: search.paper, maxResults: 1 });
  create(answer, 'ask', {
    question, _previousAnswerId: nodeId, _reviewStatus: 'pending', _isolated: true,
    _llmConfigId: modelConfigId, _modelVersion: llmSettings.model,
  });
  const inputs = search ? [...sourceIds, search.id] : sourceIds;
  const links = inputs.map(sourceNodeId => ({
    workflowId, id: sourceNodeId + '-to-' + answer.id, sourceNodeId, targetNodeId: answer.id,
    sourcePort: 'out', targetPort: 'in',
  }));
  const graph = {
    nodes: [...tx.select().from(nodes).where(eq(nodes.workflowId, workflowId)).all(), ...added],
    connections: [...tx.select().from(connections).where(eq(connections.workflowId, workflowId)).all(), ...links],
  };
  validateGraph(graph);
  const targets = new Set(added.map(n => n.id));
  const plan = executionGraph(answer.id, graph.connections, targets, graph.nodes);
  if (plan.missing.size || plan.reused.size !== sourceIds.length || sourceIds.some(id => !plan.reused.has(id))
      || plan.order.some(id => !targets.has(id) && !plan.reused.has(id))) {
    throw new DiagnosisError('无法只用已确认的材料执行，请重新诊断');
  }
  const updated = tx.update(workflows).set({ revision: sql`${workflows.revision} + 1`, updatedAt: Date.now() })
    .where(and(eq(workflows.id, workflowId), eq(workflows.revision, proposal.revision)))
    .returning({ revision: workflows.revision }).get();
  if (!updated) throw new DiagnosisError('画布已更新，请重新加载');
  tx.insert(nodes).values(added).run();
  tx.insert(connections).values(links).run();
  approveRound(tx, request);
  expireWaiting(tx, workflowId);
  const event: BranchEvent = { type: 'branch', revision: updated.revision, nodes: added, connections: links };
  return { targets, event };
}

interface Progress {
  review: (event: ReviewEvent) => void;
  branch: (event: BranchEvent) => void;
  node: (event: NodeEvent) => void;
  chunk: (id: string, text: string) => void;
}

// The scheduler emits "running" synchronously before dispatching an executor.
// Each approved ID can spend one matching allowance, in dependency order.
export function branchPermit(request: Confirmation, planned: readonly NodeRecord[]) {
  const { answer, search, budget } = request.proposal;
  const steps = [...planned];
  const remaining = { ...budget };
  return (nodeId: string) => {
    const next = steps[0];
    if (!next || next.id !== nodeId) return false;
    const node = getDb().select().from(nodes).where(and(
      eq(nodes.workflowId, request.workflowId), eq(nodes.id, nodeId))).get();
    if (!node || node.type !== next.type || node.config !== next.config) return false;
    if (search && nodeId === search.id) {
      if (node.type !== 'arxiv-search' || search.paper !== request.allowedPaper || remaining.searches < 1) return false;
      remaining.searches--;
    } else {
      if (nodeId !== answer.id || node.type !== 'ask' || remaining.answers < 1) return false;
      remaining.answers--;
    }
    steps.shift();
    return true;
  };
}

// The transaction and executeFromNode's acquisition of the workflow lock are synchronous.
// No user wait, stream write or network call can interleave between them.
export function executeProposal(request: Confirmation, signal: AbortSignal, progress: Progress) {
  signal.throwIfAborted();
  const { workflowId, runId, proposal } = request;
  if (workflowIsRunning(workflowId)) throw new DiagnosisError('工作流正在运行，请稍后重新诊断');
  const { targets, event } = consumeProposal(request, tx => appendBranch(tx, request));
  const allow = branchPermit(request, event.nodes);
  const denied = new AbortController();
  let review: Awaited<ReturnType<typeof reviewDraft>> | undefined;
  let cancelled = false;
  let announced = false;
  const execution = executeFromNode(workflowId, proposal.answer.id, undefined, undefined, progress.chunk, undefined,
    AbortSignal.any([signal, denied.signal]), {
    runId, scope: targets,
    modelsByNode: { [proposal.answer.id]: { llm: modelConnection(request.llmSettings) } },
    onNode(node) {
      const stage = node.nodeId === proposal.answer.id ? 'answer' : 'search';
      if (node.status === 'running' && (!allow(node.nodeId) || !startStage(proposal.id, stage))) {
        denied.abort();
        return;
      }
      if (!node.cached && (node.status === 'done' || node.status === 'error')) {
        finishStage(proposal.id, stage, node.status === 'done');
      }
      if (!announced) {
        announced = true;
        progress.branch(event);
      }
      // Search has no token stream. Make its completed abstract readable while the answer is still running.
      if (node.status === 'done' && node.nodeId === proposal.search?.id) {
        const paper = getDb().select({ text: nodes.outputData }).from(nodes).where(and(
          eq(nodes.id, node.nodeId), eq(nodes.workflowId, workflowId))).get();
        if (paper?.text) progress.chunk(node.nodeId, paper.text);
      }
      progress.node(node);
      if (node.status === 'done' && node.nodeId === proposal.answer.id) {
        finalizeRun(workflowId, runId, async runSignal => {
          const stop = AbortSignal.any([signal, runSignal]);
          progress.review({ type: 'review', draft: readDraft(request) });
          review = await reviewDraft(request, stop, () => startStage(proposal.id, 'review'));
          cancelled = stop.aborted;
          if (!cancelled) finishStage(proposal.id, 'review', review.verdict !== 'pending' || !!review.checks.length);
        });
      }
    },
  });
  // A tab loaded during execution must not be able to save partial results over the finished run.
  const finish = (outcome: Parameters<typeof closeRound>[1], reason: string) => getDb().transaction(tx => {
    if (closeRound(proposal.id, outcome, reason, tx)) {
      tx.update(workflows).set({ revision: sql`${workflows.revision} + 1`, updatedAt: Date.now() })
        .where(eq(workflows.id, workflowId)).run();
    }
  });
  return execution.then(result => {
    if (cancelled) throw new RunCancelledError({ status: 'cancelled', completedNodeIds: result.completedNodeIds,
      failedNodeIds: [], blockedNodeIds: [] });
    if (review) {
      finish(review.verdict, review.summary);
      if (review.verdict === 'pending') return { ...result, status: 'partial' as const, error: review.summary };
    } else finish('failed', result.error || '分支未完成。');
    return result;
  }).catch(error => {
    if (denied.signal.aborted) {
      const reason = '步骤超出确认范围或剩余预算，已停止';
      finish('failed', reason);
      throw new DiagnosisError(reason);
    }
    if (signal.aborted) finish('interrupted', '连接已中断，未自动重试。');
    else if (error instanceof RunCancelledError) finish('cancelled', '用户已取消，保留已完成的内容。');
    else finish('failed', '执行中断，请检查已追加的分支。');
    throw error;
  });
}
