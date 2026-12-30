import { z } from 'zod';
import { contentStamp, type EvidenceTrace } from './evidence';
import type { NodeRecord } from './execution';
import { isOriginalSource } from './diagnosis';

export const reviewLabels = { supported: '可据此回答', insufficient: '证据不足', pending: '待复核' } as const;
const line = z.string().trim().min(1).max(500);
export const reviewReportSchema = z.strictObject({
  verdict: z.enum(['supported', 'insufficient', 'pending']),
  summary: line,
  unresolved: z.array(line).max(8),
  checks: z.array(z.strictObject({
    statement: line, source: z.number().int().positive(), quote: z.string().trim().min(8).max(240),
    assessment: z.enum(['supported', 'mismatch', 'uncertain']), reason: line,
  })).max(24),
});
export type ReviewReport = z.infer<typeof reviewReportSchema>;
export const savedReviewSchema = reviewReportSchema.extend({
  stamp: z.string(), added: z.array(z.number().int().positive()), previousStamp: z.string(),
});
export type SavedReview = z.infer<typeof savedReviewSchema>;
export type ReviewEvent = { type: 'review'; draft: NodeRecord };

export function reviewStamp(question: string, answer: string, trace: EvidenceTrace,
  sources: readonly {type: string; outputData: unknown}[]) {
  return contentStamp(JSON.stringify([question, answer, trace,
    sources.map(n => [n.type, contentStamp(String(n.outputData))])]));
}

// Validate the saved ordering against current edges. Replacing even the unselected
// tail of a source invalidates the old verdict.
export function currentReview(answer: NodeRecord, inputs: NodeRecord[]) {
  if (answer.type !== 'ask' || !answer.config?.includes('"_review"')) return true;
  try {
    const config = JSON.parse(answer.config);
    const ids = config._sourceIds;
    if (!Array.isArray(ids) || ids.length !== inputs.length || new Set(ids).size !== ids.length) return false;
    const ordered = ids.map(id => inputs.find(n => n.id === id));
    if (ordered.some(n => !n || !isOriginalSource(n))) return false;
    const review = savedReviewSchema.safeParse(config._review);
    return review.success && review.data.verdict === config._reviewStatus &&
      review.data.stamp === reviewStamp(config.question, answer.outputData || '', config._evidence, ordered as NodeRecord[]);
  } catch { return false; }
}
