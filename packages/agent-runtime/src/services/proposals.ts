import { and, eq, inArray, or } from 'drizzle-orm';
import { closeRound, recordDiagnosis } from './rounds';
import { connections, getDb, nodes, researchProposals, workflows, type Database } from '@researchflow/db';
import {
  currentReview, diagnosisSnapshot, hasResult, isOriginalSource, modelConnection, proposalBoxes, readyModel,
  type Confirmation, type Diagnosis, type DiagnosisRequest, type ResearchProposal,
} from '@researchflow/shared';

export class DiagnosisError extends Error {}
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
const digest = (data: unknown) => Bun.CryptoHasher.hash('sha256', JSON.stringify(data), 'hex');

export function loadSelection(request: DiagnosisRequest, db: Database | Transaction = getDb()) {
  const { nodeId, sourceIds, workflowId, snapshot } = request;
  const ids = [nodeId, ...sourceIds];
  const workflow = db.select({ revision: workflows.revision }).from(workflows).where(eq(workflows.id, workflowId)).get();
  if (!workflow || workflow.revision !== (request.revision ?? 0)) {
    throw new DiagnosisError('画布版本已改变，请重新加载后再诊断');
  }
  const rows = db.select().from(nodes).where(and(eq(nodes.workflowId, workflowId), inArray(nodes.id, ids))).all();
  const answer = rows.find(n => n.id === nodeId);
  if (!answer || answer.type !== 'ask' || !hasResult(answer)) throw new DiagnosisError('请先运行并选中一份未过期的回答');
  const sources = sourceIds.map(id => {
    const source = rows.find(n => n.id === id);
    if (!source || !isOriginalSource(source)) throw new DiagnosisError('原始材料未就绪或不属于当前画布，请重新选择');
    return source;
  });
  if (diagnosisSnapshot([answer, ...sources]) !== snapshot) {
    throw new DiagnosisError('回答或材料已变更，请在画布保存后重新检查');
  }
  const links = db.select().from(connections).where(and(eq(connections.workflowId, workflowId),
    or(inArray(connections.sourceNodeId, ids), inArray(connections.targetNodeId, ids)))).orderBy(connections.id).all();
  if (answer.config?.includes('"_review"')) {
    const referenced = links.filter(edge => edge.targetNodeId === nodeId).map(edge => edge.sourceNodeId);
    const originalInputs = db.select().from(nodes).where(and(eq(nodes.workflowId, workflowId),
      inArray(nodes.id, referenced))).all();
    if (!currentReview(answer, originalInputs)) throw new DiagnosisError('回答引用的材料已改变，请重新运行后再诊断');
  }
  const version = digest({ answer, sources, links, revision: workflow.revision });
  return { answer, sources, version, revision: workflow.revision };
}

// Only the identifier and endpoint fingerprint are persisted. Credentials are supplied again on approval.
function binding(request: DiagnosisRequest, version: string, proposal: ResearchProposal) {
  const { workflowId, nodeId, question, sourceIds, allowedPaper, llmSettings, modelConfigId } = request;
  const { provider, model, baseUrl } = modelConnection(llmSettings);
  return JSON.stringify({ workflowId, nodeId, question, sourceIds, version, allowedPaper, modelConfigId,
    provider, model, endpoint: digest(baseUrl ?? ''), proposal });
}

export function finishDiagnosis(request: DiagnosisRequest, version: string, result: Diagnosis, roundId?: string): Diagnosis {
  const { workflowId } = request;
  return getDb().transaction(tx => {
    const current = loadSelection(request, tx);
    if (version !== current.version) throw new DiagnosisError('材料或连线已改变，请重新诊断');
    if (result.kind !== 'search' && result.kind !== 'reuse') {
      if (roundId) recordDiagnosis(tx, roundId, result);
      return result;
    }
    const { canvas } = tx.select({ canvas: workflows.canvasState }).from(workflows).where(eq(workflows.id, workflowId)).get()!;
    const store = JSON.parse(canvas || '{}')?.store;
    const shape = (n: Pick<typeof nodes.$inferSelect, 'id' | 'positionX' | 'positionY'>) => {
      const props = store?.[n.id]?.props;
      return { x: n.positionX, y: n.positionY, w: Number(props?.w) || 240, h: Number(props?.h) || 180 };
    };
    const layout = tx.select({ id: nodes.id, positionX: nodes.positionX, positionY: nodes.positionY })
      .from(nodes).where(eq(nodes.workflowId, workflowId)).all().map(shape);
    const [answer, search] = proposalBoxes(layout, shape(current.answer), result.kind);
    const place = ({ x, y }: { x: number; y: number }) => ({ id: 'shape:' + crypto.randomUUID(), x, y });
    if (search && (!result.paper || result.paper !== request.allowedPaper)) throw new DiagnosisError('论文不在允许范围内');
    const proposal: ResearchProposal = {
      id: roundId ?? crypto.randomUUID(), revision: current.revision, answer: place(answer),
      search: search ? { ...place(search), paper: result.paper! } : null,
      budget: { searches: search ? 1 : 0, answers: 1, reviews: 1 },
    };
    tx.insert(researchProposals).values({
      id: proposal.id, workflowId, status: 'pending', createdAt: Date.now(), manifest: binding(request, version, proposal),
    }).run();
    if (roundId) recordDiagnosis(tx, roundId, { ...result, proposal });
    return { ...result, proposal };
  });
}

function pending(workflowId: string, id: string) {
  return and(eq(researchProposals.workflowId, workflowId), eq(researchProposals.id, id), eq(researchProposals.status, 'pending'));
}

export function declineProposal(workflowId: string, id: string) {
  return getDb().transaction(tx => {
    const declined = tx.update(researchProposals).set({ status: 'declined' }).where(pending(workflowId, id))
      .returning({ id: researchProposals.id }).get();
    if (declined) closeRound(id, 'declined', '用户结束或调整了本轮范围，没有执行分支。', tx);
    return !!declined;
  });
}

// The update and the graph mutation must commit or roll back together. No async work in this transaction.
export function consumeProposal<T>(request: Confirmation, append: (tx: Transaction) => T) {
  if (!readyModel(request.llmSettings)) throw new DiagnosisError('请检查模型配置');
  const { proposal, workflowId, runId } = request;
  return getDb().transaction(tx => {
    const match = pending(workflowId, proposal.id);
    const record = tx.select().from(researchProposals).where(match).get();
    if (!record) throw new DiagnosisError('提案已失效或已处理，请重新加载画布后再诊断');
    const current = loadSelection(request, tx);
    if (record.manifest !== binding(request, current.version, proposal)) {
      throw new DiagnosisError('提案、模型或画布内容已改变，请重新诊断');
    }
    const result = tx.update(researchProposals).set({ status: 'used', consumedAt: Date.now(), runId }).where(match)
      .returning({ id: researchProposals.id }).get();
    if (!result) throw new DiagnosisError('该提案已被处理');
    return append(tx);
  }, { behavior: 'immediate' });
}
