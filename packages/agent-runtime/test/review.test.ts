import { describe, expect, it } from 'bun:test';
import { researchMaterials, traceEvidence } from '@researchflow/shared';
import { evaluateReview, invalidEvidence } from '../src/services/review';

const quote = 'The top-20 accuracy was 9%-19% absolute above the baseline.';
const { items, omitted } = researchMaterials([{ nodeId: 'source', nodeType: 'text-input', data: quote }], '准确率');
const answer = '准确率提高了 9–19 个百分点 [1]。';
const quotes = [{ id: 1, quote }];
const context = { question: '准确率', answer, items, quotes, omitted };
const check = { statement: '准确率提高了 9–19 个百分点', quote, source: 1, assessment: 'supported' as const, reason: '绝对差值' };
const report = { verdict: 'supported' as const, summary: '在所述基线上成立。', unresolved: [], checks: [check] };

describe('AC-08 independent review', () => {
  it('can support a bounded answer or flag insufficient evidence without another action', () => {
    expect(evaluateReview(JSON.stringify(report), context)).toEqual(report);
    const insufficient = { ...report, verdict: 'insufficient' as const, unresolved: ['未提供时间成本。'] };
    expect(evaluateReview(JSON.stringify(insufficient), context)).toEqual(insufficient);
  });
  it('downgrades relative gain even if the reviewer accepts the matching original sentence', () => {
    const statement = '准确率相对提升 9%';
    const data = { ...report, checks: [{ ...check, statement }] };
    const result = evaluateReview(JSON.stringify(data), { ...context, answer: statement + ' [1]。' });
    expect(result.verdict).toBe('pending');
    expect(result.checks[0].assessment).toBe('mismatch');
  });
  it('binds the check to the cited sentence, exact quote, and verdict with no extra actions', () => {
    for (const change of [{ source: 9 }, { statement: '不存在的主张' }, { quote: 'fabricated quotation' }, { assessment: 'uncertain' }]) {
      const data = { ...report, checks: [{ ...check, ...change }] };
      expect(evaluateReview(JSON.stringify(data), context).verdict).toBe('pending');
    }
    for (const data of [{ ...report, action: 'search' }, { ...report, checks: [] }, { ...report, verdict: 'retry' }]) {
      expect(evaluateReview(JSON.stringify(data), context).verdict).toBe('pending');
    }
    expect(evaluateReview(JSON.stringify(report), { ...context, answer: answer + '速度提高 20 倍 [1]。' }).verdict).toBe('pending');
  });
  it('rejects invalid numbers, fabricated spans and secondary sources before a semantic review', () => {
    const trace = traceEvidence(items, omitted, answer, quotes);
    expect(invalidEvidence(context, trace)).toBeUndefined();
    expect(invalidEvidence({ ...context, answer: '无效 [3]' }, trace)).toBeDefined();
    expect(invalidEvidence({ ...context, quotes: [{ id: 1, quote: 'not a real quote' }] }, trace)).toBeDefined();
    const secondary = researchMaterials([{ nodeId: 'other', nodeType: 'summarize', data: quote }], '');
    expect(invalidEvidence({ ...context, ...secondary }, traceEvidence(secondary.items, 0, answer, quotes))).toContain('原始材料');
  });
});
