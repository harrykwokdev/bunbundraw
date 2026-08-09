import { z } from 'zod';

export const createWorkflowSchema = z.object({
  name: z.string().optional(),
  canvasState: z.string().optional(),
});

export const updateWorkflowSchema = z.object({
  name: z.string().optional(),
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

export const executeRequestSchema = z.object({
  nodeId: z.string(),
  workflowId: z.string(),
  llmSettings: llmSettingsSchema.optional(),
  slotLlmSettings: z.record(z.string(), llmSettingsSchema).optional(),
  customPrompts: z.record(z.string(), z.string()).optional(),
});

export const testConnectionSchema = z.object({
  provider: z.string(),
  apiKey: z.string(),
  model: z.string(),
  baseUrl: z.string().optional(),
});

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
