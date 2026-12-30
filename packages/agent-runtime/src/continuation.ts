import { DiagnosisError, finishDiagnosis, loadSelection } from './services/proposals';
import { beginRound, closeRound } from './services/rounds';
import { streamChat } from '@researchflow/llm';
import { buildDiagnosisPrompt } from '@researchflow/prompts';
import {
  citationIds, evidenceLabel, evidenceReviewSchema,
  modelConnection, normalizeQuote, readyModel, researchMaterials, traceEvidence,
  type Diagnosis, type DiagnosisRequest, type EvidenceItem, type EvidenceReview,
} from '@researchflow/shared';

// Only selected, ready sources participate. Never let a model direct a network request.
export function nextStep(
  review: Pick<EvidenceReview, 'decision' | 'neededPaper'>,
  items: EvidenceItem[], allowedPaper?: string,
) {
  if (review.decision !== 'revise') return { kind: review.decision };
  const target = review.neededPaper;
  if (!target) return { kind: 'reuse' as const };
  const present = items.some(item => {
    if (item.kind !== 'arXiv 摘要') return false;
    const id = item.url?.split('/abs/')[1];
    return id === target || id?.replace(/v\d+$/, '') === target;
  });
  if (present) return { kind: 'reuse' as const };
  if (target !== allowedPaper) return { kind: 'review' as const };
  return { kind: 'search' as const, paper: target };
}

function evaluate(raw: string, input: Parameters<typeof buildDiagnosisPrompt>[0], invalidCitations: boolean): Diagnosis {
  const { items, omitted, allowedPaper } = input;
  const review = (gap: string): Diagnosis => ({
    kind: 'review', claims: [], omitted, summary: '未能确认本轮依据，已停止。', gap,
  });
  let value: unknown;
  try {
    value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  } catch { return review('模型没有返回完整的诊断，请检查模型或缩小范围。'); }
  const result = evidenceReviewSchema.safeParse(value);
  if (!result.success) return review('判断格式无效或包含不允许的操作。');
  const { decision, claims, gap, summary, neededPaper } = result.data;
  if ((decision !== 'revise' && neededPaper) || (decision !== 'sufficient' && !gap)) {
    return review('缺口与建议的行动不一致。');
  }
  if (decision === 'sufficient' && (!claims.length || invalidCitations)) {
    return review('缺少可核对的原句，或原回答含有无效引文。');
  }
  const step = nextStep(result.data, items, allowedPaper);
  if (step.kind === 'review') return review('所需论文超出本次允许的范围，未发起检索。');

  const checked = traceEvidence(items, omitted, claims.map(c => '[' + c.source + ']').join(''),
    claims.map(c => ({ id: c.source, quote: c.quote })));
  if (checked.rejected.length) return review('材料编号越界或引文与所选原文不符，请核对材料。');
  const located = claims.map(c => {
    const item = items[c.source - 1];
    return { ...c, quote: normalizeQuote(c.quote), label: evidenceLabel(item), nodeId: item.source,
      page: item.page, url: item.url, excerpted: item.excerpted };
  });
  return { ...step, summary, gap, claims: located, omitted };
}

/** Read a bounded selection twice to reject edits made during the single model call.
 * Only actionable proposals are persisted. The graph remains unchanged. */
export async function diagnoseAnswer(request: DiagnosisRequest, signal: AbortSignal): Promise<Diagnosis> {
  signal.throwIfAborted();
  const { question, llmSettings, allowedPaper } = request;
  if (!readyModel(llmSettings)) throw new DiagnosisError('请先配置诊断模型');
  const { answer, sources, version } = loadSelection(request);
  const { items, omitted } = researchMaterials(sources.map(n => ({
    nodeId: n.id, nodeType: n.type, data: n.outputData,
  })), question);
  if (!items.length || items.some(i => i.kind === '检索无结果' || !i.content.trim())) {
    throw new DiagnosisError('所选材料没有可核对的原文，请移除空结果');
  }
  const text = answer.outputData!;
  if (text.length > 24000) throw new DiagnosisError('原回答过长，请先缩短至 24,000 字符以内');
  const trace = JSON.parse(answer.config || '{}')?._evidence;
  const invalidCitations = !!trace && (trace.rejected?.length > 0 ||
    citationIds(text).some(id => !trace.fingerprints?.[id - 1]));
  const input = { question, answer: text, items, omitted, allowedPaper };
  const id = beginRound(request, items, omitted);
  try {
    let raw = '';
    for await (const delta of streamChat({
      ...modelConnection(llmSettings), messages: buildDiagnosisPrompt(input),
      abortSignal: signal, maxTokens: 4096,
    })) raw += delta;
    signal.throwIfAborted();
    return finishDiagnosis(request, version, evaluate(raw, input, invalidCitations), id);
  } catch (error) {
    if (signal.aborted) closeRound(id, 'cancelled', '诊断已取消。');
    else if (error instanceof DiagnosisError) closeRound(id, 'expired', error.message);
    else closeRound(id, 'failed', '诊断请求失败，未自动重试。');
    throw error;
  }
}
