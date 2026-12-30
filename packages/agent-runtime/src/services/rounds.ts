import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { getDb, nodes, researchProposals, researchRounds, workflows, type Database } from '@researchflow/db';
import {
  contentStamp, evidenceLabel, fingerprint, researchMaterials,
  type Confirmation, type Diagnosis, type DiagnosisRequest, type EvidenceItem, type ResearchRound,
  type ResearchStage, type RoundOutcome,
} from '@researchflow/shared';
import { workflowIsRunning } from './run-state';

type Writer = Database | Parameters<Parameters<Database['transaction']>[0]>[0];
type Row = typeof researchRounds.$inferSelect;
const decode = (row: Row): ResearchRound => JSON.parse(row.journal);
const locate = (items: EvidenceItem[]) => items.map(item => ({
  source: item.source, page: item.page, label: evidenceLabel(item).slice(0, 320),
  version: item.kind === 'arXiv 摘要' ? item.url?.split('/abs/')[1] : undefined,
  range: item.range, excerpted: item.excerpted, fingerprint: fingerprint(item),
}));

// The row is bounded by the four possible stages. A terminal write is immutable, even on late callbacks.
function change(db: Writer, id: string, apply: (r: ResearchRound) => boolean) {
  const row = db.select().from(researchRounds).where(eq(researchRounds.id, id)).get();
  if (!row || row.endedAt !== null) return false;
  const round = decode(row);
  if (!apply(round)) return false;
  return !!db.update(researchRounds).set({ state: round.state, answerId: round.answerId, endedAt: round.endedAt,
    journal: JSON.stringify(round) }).where(and(eq(researchRounds.id, id), isNull(researchRounds.endedAt),
      eq(researchRounds.journal, row.journal))).returning({ id: researchRounds.id }).get();
}

export function beginRound(request: DiagnosisRequest, items: EvidenceItem[], omitted: number) {
  const { workflowId, nodeId: originalId, question, sourceIds, snapshot, allowedPaper, revision,
    modelConfigId, llmSettings: { model, provider } } = request;
  const id = crypto.randomUUID(), createdAt = Date.now();
  const round: ResearchRound = {
    id, workflowId, originalId, createdAt, question, sourceIds, snapshot, revision: revision ?? 0,
    allowedPaper, modelConfigId, model, provider, state: 'diagnosing', calls: { models: 1, searches: 0 },
    steps: [{ stage: 'diagnosis', at: createdAt, status: 'running' }], materials: locate(items), omitted,
  };
  getDb().insert(researchRounds).values({ id, workflowId, originalId, createdAt,
    state: 'diagnosing', journal: JSON.stringify(round) }).run();
  return id;
}

function end(r: ResearchRound, outcome: RoundOutcome, reason: string) {
  const step = r.steps.at(-1);
  if (step?.status === 'running') {
    step.status = outcome === 'interrupted' || outcome === 'cancelled' || outcome === 'failed' ? outcome : 'done';
  }
  r.state = 'closed';
  r.endedAt = Date.now();
  r.outcome = outcome;
  r.reason = reason.slice(0, 500);
  return true;
}

export function closeRound(id: string, outcome: RoundOutcome, reason: string, db: Writer = getDb()) {
  return change(db, id, r => end(r, outcome, reason));
}

export function recordDiagnosis(tx: Writer, id: string, result: Diagnosis) {
  if (!change(tx, id, r => {
    if (r.state !== 'diagnosing') return false;
    r.diagnosis = result;
    r.steps[0].status = 'done';
    if (!result.proposal) return end(r, result.kind === 'sufficient' || result.kind === 'insufficient'
      ? result.kind : 'pending', result.gap || result.summary);
    r.state = 'waiting';
    return true;
  })) throw new Error('诊断已结束');
}

export function approveRound(tx: Writer, request: Confirmation) {
  if (!change(tx, request.proposal.id, r => {
    if (r.state !== 'waiting' || r.workflowId !== request.workflowId || r.approvedAt ||
        r.diagnosis?.proposal?.id !== request.proposal.id) return false;
    r.state = 'running';
    r.approvedAt = Date.now();
    r.answerId = request.proposal.answer.id;
    return true;
  })) throw new Error('未找到待确认的研究记录');
}

export function expireWaiting(db: Writer, workflowId: string) {
  const waiting = db.select({ id: researchRounds.id }).from(researchRounds).where(and(
    eq(researchRounds.workflowId, workflowId), eq(researchRounds.state, 'waiting'))).all();
  for (const { id } of waiting) closeRound(id, 'expired', '画布已变更，需重新诊断。', db);
  db.update(researchProposals).set({ status: 'expired' }).where(and(
    eq(researchProposals.workflowId, workflowId), eq(researchProposals.status, 'pending'))).run();
}

// Debit one stage before dispatch. No continuation can reserve more than its frozen proposal.
export function startStage(id: string, stage: Exclude<ResearchStage, 'diagnosis'>) {
  const db = getDb();
  return change(db, id, r => {
    const proposal = r.diagnosis?.proposal;
    const order = proposal?.search ? ['diagnosis', 'search', 'answer', 'review'] : ['diagnosis', 'answer', 'review'];
    if (r.state !== 'running' || !proposal || order[r.steps.length] !== stage ||
        r.steps.some(s => s.stage === stage || s.status !== 'done')) return false;
    if (stage === 'search') {
      if (!proposal.search || r.calls.searches >= Math.min(proposal.budget.searches, 1)) return false;
      r.calls.searches++;
    } else {
      if (r.calls.models >= 3 || r.calls.models >= 1 + proposal.budget.answers + proposal.budget.reviews ||
          (stage === 'review' ? !proposal.budget.reviews : !proposal.budget.answers)) return false;
      r.calls.models++;
    }
    if (stage === 'answer') {
      const ids = [...r.sourceIds, ...(proposal.search ? [proposal.search.id] : [])];
      const rows = db.select().from(nodes).where(and(eq(nodes.workflowId, r.workflowId), inArray(nodes.id, ids))).all();
      const { items, omitted } = researchMaterials(ids.map(nodeId => {
        const n = rows.find(row => row.id === nodeId)!;
        return { nodeId, nodeType: n.type, data: n.outputData };
      }), r.question);
      r.answerMaterials = locate(items);
      r.answerOmitted = omitted;
    }
    r.steps.push({ stage, at: Date.now(), status: 'running' });
    return true;
  });
}

export function finishStage(id: string, stage: ResearchStage, success: boolean) {
  return change(getDb(), id, r => {
    const last = r.steps.at(-1);
    if (r.state !== 'running' || last?.stage !== stage || last.status !== 'running') return false;
    last.status = success ? 'done' : 'failed';
    if (stage === 'answer' && success && r.answerId) {
      const draft = getDb().select({ text: nodes.outputData }).from(nodes).where(eq(nodes.id, r.answerId)).get();
      if (draft?.text) r.answerStamp = contentStamp(draft.text);
    }
    return true;
  });
}

export function listRounds(workflowId: string, nodeId: string) {
  return getDb().select().from(researchRounds).where(and(eq(researchRounds.workflowId, workflowId),
    or(eq(researchRounds.originalId, nodeId), eq(researchRounds.answerId, nodeId))))
    .orderBy(desc(researchRounds.createdAt)).limit(25).all().map(decode);
}

// On startup only. Keep completed inputs and drafts. Never replay network requests.
export function recoverInterruptedRuns() {
  return getDb().transaction(tx => {
    const open = tx.select().from(researchRounds).where(inArray(researchRounds.state, ['running', 'diagnosing'])).all();
    let count = 0;
    for (const row of open) {
      const r = decode(row);
      if (workflowIsRunning(r.workflowId)) continue;
      const proposal = r.diagnosis?.proposal;
      if (!closeRound(r.id, 'interrupted', '服务中断，已停止。未自动重发请求。', tx)) continue;
      count++;
      if (proposal && r.state === 'running') {
        const ids = [proposal.answer.id, ...(proposal.search ? [proposal.search.id] : [])];
        tx.update(nodes).set({ status: 'cancelled', outputData: null, errorMessage: '服务中断，未自动重试' })
          .where(and(eq(nodes.workflowId, r.workflowId), inArray(nodes.id, ids), inArray(nodes.status, ['idle', 'queued', 'running']))).run();
        tx.update(workflows).set({ revision: sql`${workflows.revision} + 1` }).where(eq(workflows.id, r.workflowId)).run();
      }
    }
    return count;
  }, { behavior: 'immediate' });
}
