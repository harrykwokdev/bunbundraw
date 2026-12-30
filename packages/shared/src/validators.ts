import { z } from 'zod';

export const createWorkflowSchema = z.object({
  name: z.string().optional(),
  canvasState: z.string().optional(),
});

export const updateWorkflowSchema = z.object({
  name: z.string().optional(),
  revision: z.number().int().nonnegative().optional(),
  canvasState: z.unknown().optional(),
});

export const createNodeSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  type: z.string(),
  positionX: z.number().optional().default(0),
  positionY: z.number().optional().default(0),
  config: z.record(z.string(), z.unknown()).optional(),
  inputData: z.unknown().optional(),
});

export const updateNodeSchema = z.object({
  id: z.string(),
  positionX: z.number().optional(),
  positionY: z.number().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  inputData: z.unknown().optional(),
  outputData: z.unknown().optional(),
  status: z.string().optional(),
  errorMessage: z.string().nullable().optional(),
});

export const createConnectionSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  sourceNodeId: z.string(),
  targetNodeId: z.string(),
  sourcePort: z.string().default(''),
  targetPort: z.string().default(''),
});

export const deleteConnectionSchema = z.object({
  id: z.string().optional(),
  workflowId: z.string().optional(),
});

export const llmSettingsSchema = z.object({
  provider: z.string(),
  apiKey: z.string(),
  model: z.string(),
  baseUrl: z.string().optional(),
});

export const cancelRunSchema = z.object({ runId: z.uuid(), workflowId: z.string() });

export const executeRequestSchema = z.object({
  scope: z.enum(['branch', 'node', 'plan']).optional(),
  runId: z.uuid().optional(),
  nodeId: z.string(),
  workflowId: z.string(),
  llmSettings: llmSettingsSchema.optional(),
  slotLlmSettings: z.record(z.string(), llmSettingsSchema).optional(),
  modelsByNode: z.record(z.string(), z.object({
    llm: llmSettingsSchema.optional(),
    slots: z.record(z.string(), llmSettingsSchema).optional(),
  })).optional(),
  customPrompts: z.record(z.string(), z.string()).optional(),
});

export type ExecuteRequest = z.infer<typeof executeRequestSchema>;

export const paperIdSchema = z.string().trim().regex(/^\d{4}\.\d{4,5}(?:v[1-9]\d*)?$/).max(32);
export const diagnosisRequestSchema = z.strictObject({
  workflowId: z.string().min(1),
  nodeId: z.string().min(1),
  question: z.string().trim().min(1).max(3000),
  sourceIds: z.array(z.string().min(1)).min(1).max(24).refine(ids => new Set(ids).size === ids.length),
  snapshot: z.string().min(1).max(64),
  allowedPaper: paperIdSchema.optional(),
  modelConfigId: z.string().min(1).max(128).optional(),
  revision: z.number().int().nonnegative().optional(),
  llmSettings: llmSettingsSchema.extend({
    provider: z.enum(['openai', 'anthropic']),
    model: z.string().trim().min(1),
  }).strict(),
});
export type DiagnosisRequest = z.infer<typeof diagnosisRequestSchema>;

const proposedNode = z.strictObject({ id: z.string().startsWith('shape:'), x: z.number(), y: z.number() });
export const proposalSchema = z.strictObject({
  id: z.uuid(),
  revision: z.number().int().nonnegative(),
  answer: proposedNode,
  search: proposedNode.extend({ paper: paperIdSchema }).nullable(),
  budget: z.strictObject({ searches: z.union([z.literal(0), z.literal(1)]), answers: z.literal(1), reviews: z.literal(1) }),
});
export type ResearchProposal = z.infer<typeof proposalSchema>;
export const confirmationSchema = diagnosisRequestSchema.extend({ proposal: proposalSchema, runId: z.uuid() });
export type Confirmation = z.infer<typeof confirmationSchema>;
export const declineSchema = z.strictObject({ workflowId: z.string().min(1), proposalId: z.uuid() });

export const evidenceReviewSchema = z.strictObject({
  decision: z.enum(['sufficient', 'insufficient', 'revise']),
  summary: z.string().trim().min(1).max(500),
  gap: z.string().trim().max(500),
  neededPaper: paperIdSchema.nullish(),
  claims: z.array(z.strictObject({
    statement: z.string().trim().min(1).max(300),
    scope: z.string().trim().min(1).max(300),
    source: z.number().int().positive(),
    quote: z.string().trim().min(8).max(240),
  })).max(8),
});
export type EvidenceReview = z.infer<typeof evidenceReviewSchema>;

export const planSchema = z.object({
  title: z.string().optional(),
  rationale: z.string().optional(),
  nodes: z.array(z.object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    type: z.string(),
    label: z.string().optional(),
    purpose: z.string().max(300).optional(),
    config: z.record(z.string(), z.unknown()).default({}),
    inputData: z.union([z.string(), z.object({text: z.string()})]).optional(),
  })).min(1).max(64),
  edges: z.array(z.object({ from: z.string(), to: z.string() })),
});

export type Plan = z.infer<typeof planSchema>;

export const testConnectionSchema = llmSettingsSchema.extend({ model: z.string().trim().min(1) });
export const listModelsSchema = llmSettingsSchema.omit({ model: true });

const chatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string(),
});

export const streamRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1),
  provider: z.enum(['openai', 'anthropic']),
});

export const deleteNodeSchema = z.object({
  id: z.string(),
});

export const syncNodeSchema = z.object({
  id: z.string(),
  type: z.string(),
  positionX: z.number(),
  positionY: z.number(),
  inputData: z.unknown(),
  config: z.record(z.string(), z.unknown()),
  outputData: z.unknown().optional(),
  status: z.string().optional(),
  errorMessage: z.string().nullable().optional(),
});

export const syncConnectionSchema = z.object({
  id: z.string(),
  sourceNodeId: z.string(),
  sourcePort: z.string(),
  targetNodeId: z.string(),
  targetPort: z.string(),
});

export const syncGraphSchema = z.object({
  workflowId: z.string(),
  revision: z.number().int().nonnegative().optional(),
  canvasState: z.unknown(),
  nodes: z.array(syncNodeSchema),
  connections: z.array(syncConnectionSchema),
});

export type SyncGraphInput = z.infer<typeof syncGraphSchema>;

export const createLibraryItemSchema = z.object({
  id: z.string().optional(),
  workflowId: z.string().optional(),
  source: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  tags: z.array(z.string()).optional(),
  metadata: z.unknown().optional(),
});

export const importWorkflowSchema = z.object({
  workflow: z.object({
    name: z.string(),
    canvasState: z.unknown().optional(),
  }),
  nodes: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        positionX: z.number(),
        positionY: z.number(),
        config: z.unknown().optional(),
        inputData: z.unknown().optional(),
        outputData: z.unknown().optional(),
        status: z.string().optional(),
        errorMessage: z.string().nullable().optional(),
      }),
    ),
  connections: z
    .array(
      z.object({
        sourceNodeId: z.string(),
        sourcePort: z.string(),
        targetNodeId: z.string(),
        targetPort: z.string(),
      }),
    ),
});

export type CreateLibraryItemInput = z.infer<typeof createLibraryItemSchema>;
export type ImportWorkflowInput = z.infer<typeof importWorkflowSchema>;
