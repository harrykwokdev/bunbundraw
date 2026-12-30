import type { Diagnosis } from './diagnosis';
import type { EvidenceItem } from './evidence';
import type { ReviewReport } from './review';

export const stageNames = { diagnosis: '诊断', search: '检索', answer: '作答', review: '复核' } as const;
export type ResearchStage = keyof typeof stageNames;
export type RoundOutcome = ReviewReport['verdict'] | 'sufficient' | 'declined' | 'expired' | 'failed' | 'cancelled' | 'interrupted';
export type SourceLocation = Pick<EvidenceItem, 'source' | 'page' | 'range' | 'excerpted'> & {
  label: string; version?: string; fingerprint: string;
};

export interface ResearchRound {
  id: string;
  workflowId: string;
  originalId: string;
  answerId?: string;
  state: 'diagnosing' | 'waiting' | 'running' | 'closed';
  createdAt: number;
  approvedAt?: number;
  endedAt?: number;
  outcome?: RoundOutcome;
  reason?: string;
  question: string;
  revision: number;
  snapshot: string;
  sourceIds: string[];
  allowedPaper?: string;
  model: string;
  modelConfigId?: string;
  provider: string;
  diagnosis?: Diagnosis;
  steps: { stage: ResearchStage; at: number; status: 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted' }[];
  calls: { models: number; searches: number };
  materials: SourceLocation[];
  answerMaterials?: SourceLocation[];
  omitted: number;
  answerOmitted?: number;
  answerStamp?: string;
}
