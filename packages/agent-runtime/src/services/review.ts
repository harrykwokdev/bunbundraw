import { and, eq, inArray } from 'drizzle-orm';
import { getDb, nodes } from '@researchflow/db';
import { streamChat } from '@researchflow/llm';
import { buildReviewPrompt } from '@researchflow/prompts';
import {
  citationIds, contentStamp, fingerprint, isOriginalSource, modelConnection, normalizeQuote, researchMaterials,
  reviewReportSchema, reviewStamp, traceEvidence, type Confirmation, type EvidenceTrace, type ReviewReport,
  type SavedReview,
} from '@researchflow/shared';

type Context = Parameters<typeof buildReviewPrompt>[0];

export function pendingReview(summary: string): ReviewReport {
  return { verdict: 'pending', summary, unresolved: [], checks: [] };
}

export function invalidEvidence({ answer, items, quotes }: Context, trace: EvidenceTrace) {
  const used = citationIds(answer);
  if (trace.rejected.length || used.some(id => !items[id - 1] || !quotes.some(q => q.id === id))) {
    return '引用编号越界、缺少原句或引文未匹配，无法确认事实依据。';
  }
  if (!used.length) return '新回答没有标出可复核的引用。';
  if (items.some(i => ['上游模型输出', '文献库记录', '检索无结果'].includes(i.kind))) return '缺少可核查的原始材料。';
  if (trace.fingerprints.length !== items.length || items.some((i, k) => fingerprint(i) !== trace.fingerprints[k])) {
    return '实际使用的材料已经改变，请重新核对。';
  }
  const checked = traceEvidence(items, trace.omitted, answer, quotes);
  if (checked.rejected.length || checked.quotes.length !== quotes.length) return '引文与作答节选不符。';
}

function unitConflict(statement: string, quote: string) {
  // Only reject clear conflicts. Conversions and other semantic checks still require the reviewer.
  const percent = /\d\s*[%％]|相对(?:增加|提升|增幅)/;
  if (/absolute|percentage points?|百分点/i.test(quote) && percent.test(statement) &&
      !/绝对|百分点|absolute|percentage points?/i.test(statement)) return true;
  if (/\d\s*(?:ms\b|毫秒)/i.test(statement) && /\d\s*(?:s\b|seconds?\b|秒)/i.test(quote) &&
      !/\d\s*(?:ms\b|毫秒)/i.test(quote)) return true;
  return false;
}

export function evaluateReview(raw: string, context: Context): ReviewReport {
  const invalid = pendingReview('复核结果不完整或超出允许范围，已保留草稿。');
  let data: unknown;
  try { data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')); }
  catch { return invalid; }
  const parsed = reviewReportSchema.safeParse(data);
  if (!parsed.success) return invalid;
  const report = parsed.data;
  const { answer, quotes } = context;
  const sentences = answer.split(/[。！？\n]|(?<=\.)\s+/).map(normalizeQuote).filter(Boolean);
  const checks = report.checks.map(c => ({ ...c, statement: normalizeQuote(c.statement), quote: normalizeQuote(c.quote) }));
  for (const c of checks) {
    const sentence = sentences.find(s => s.includes(c.statement) && citationIds(s).includes(c.source));
    if (!sentence || !quotes.some(q => q.id === c.source && q.quote === c.quote)) {
      return pendingReview('复核所指的主张、编号或原句与新回答不一致，请对照原文。');
    }
    if (unitConflict(sentence, c.quote)) {
      c.assessment = 'mismatch';
      c.reason = '回答和原文使用的单位或增幅口径不同，请核对数值。';
    }
  }
  const missing = sentences.some(s => citationIds(s).some(id =>
    !checks.some(c => c.source === id && s.includes(c.statement))));
  const unverified = sentences.some(s => !citationIds(s).length && /\d+(?:\.\d+)?\s*(?:[%％]|毫秒|秒|倍|百分点|ms\b|个数据集)/i.test(s));
  if (checks.some(c => c.assessment !== 'supported') || missing || !checks.length || unverified) {
    return { ...report, checks, verdict: 'pending', summary: missing || !checks.length || unverified
      ? '有引用或数值尚未逐项核清，请人工核对。' : '部分主张和原文不一致或适用条件尚未核清。' };
  }
  if (report.verdict === 'insufficient' && !report.unresolved.length) return invalid;
  return { ...report, checks };
}

export function readDraft(request: Confirmation) {
  return getDb().select().from(nodes).where(and(eq(nodes.workflowId, request.workflowId),
    eq(nodes.id, request.proposal.answer.id))).get()!;
}

function reviewInput(request: Confirmation) {
  const draft = readDraft(request);
  const config = JSON.parse(draft.config!);
  const trace: EvidenceTrace = config._evidence;
  const ids = [...request.sourceIds, ...(request.proposal.search ? [request.proposal.search.id] : [])];
  const rows = getDb().select().from(nodes).where(and(eq(nodes.workflowId, request.workflowId),
    inArray(nodes.id, ids))).all();
  const sources = ids.map(id => rows.find(n => n.id === id)!);
  if (draft.status !== 'done' || !draft.outputData || !trace || config.question !== request.question ||
      JSON.stringify(config._sourceIds) !== JSON.stringify(ids) || sources.some(n => !n || !isOriginalSource(n))) {
    throw new Error('原始输入或草稿已变化');
  }
  const { items, omitted } = researchMaterials(sources.map(n => ({
    nodeId: n.id, nodeType: n.type, data: n.outputData,
  })), request.question);
  const context = { items, omitted, quotes: trace.quotes, question: request.question, answer: draft.outputData };
  return { context, config, trace, draft, stamp: reviewStamp(request.question, draft.outputData, trace, sources) };
}

// Only B and its exact, ordered excerpts enter the model context. There is no tool interface.
export async function reviewDraft(request: Confirmation, signal: AbortSignal, spend: () => boolean) {
  const { context, stamp, config, trace, draft } = reviewInput(request);
  const problem = invalidEvidence(context, trace);
  let report: ReviewReport;
  if (problem) report = pendingReview(problem);
  else if (signal.aborted) report = pendingReview('复核已取消，草稿和已完成的检索已保留。');
  else if (!spend()) report = pendingReview('本轮没有剩余的复核次数，已保留草稿。');
  else {
    let raw = '';
    try {
      for await (const text of streamChat({
        ...modelConnection(request.llmSettings), abortSignal: signal, maxTokens: 4096,
        messages: buildReviewPrompt(context),
      })) raw += text;
      signal.throwIfAborted();
      report = evaluateReview(raw, context);
    } catch {
      report = pendingReview(signal.aborted ? '复核已取消，已保留草稿。' : '复核请求失败或超时，已保留草稿，未自动重试。');
    }
  }
  if (reviewInput(request).stamp !== stamp) throw new Error('复核期间原始输入或草稿已变化');
  // Compare cited passages locally, including previously selected but uncited papers. Never send A to the reviewer.
  const previous = getDb().select().from(nodes).where(and(eq(nodes.workflowId, request.workflowId),
    eq(nodes.id, request.nodeId))).get();
  const oldConfig = JSON.parse(previous?.config || '{}');
  const oldTrace = oldConfig._evidence as EvidenceTrace | undefined;
  const prior = new Set(citationIds(previous?.outputData || '').map(id => oldTrace?.fingerprints?.[id-1]));
  const added = context.items.flatMap((item, i) => {
    const seen = oldTrace ? prior.has(fingerprint(item)) : oldConfig._sourceIds?.includes(item.source);
    return !seen && context.quotes.some(q => q.id === i + 1) ? [i + 1] : [];
  });
  const saved: SavedReview = { ...report, stamp, previousStamp: contentStamp(previous?.outputData || ''),
    added };
  getDb().update(nodes).set({ config: JSON.stringify({ ...config, _review: saved, _reviewStatus: saved.verdict }) })
    .where(and(eq(nodes.id, draft.id), eq(nodes.workflowId, draft.workflowId))).run();
  return saved;
}
