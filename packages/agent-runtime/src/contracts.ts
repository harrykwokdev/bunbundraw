export interface LLMSettings {
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface IdeaSlotConfig {
  style: string;
  llmConfigId?: string;
}

export interface NodeConfig {
  ideaCount?: number;
  focus?: string;
  ideaSlots?: IdeaSlotConfig[];
  provider?: string;
  model?: string;
  temperature?: number;
  question?: string;
  [key: string]: unknown;
}

export interface NodeRecord {
  id: string;
  workflowId: string;
  type: string;
  positionX: number;
  positionY: number;
  config: string | null;
  inputData: string | null;
  outputData: string | null;
  status: string | null;
  errorMessage: string | null;
}

export interface UpstreamOutput {
  nodeId: string;
  nodeType: string;
  data: unknown;
}

export interface CreatedChildNode {
  id: string;
  type: string;
  positionX: number;
  positionY: number;
  config: string;
  inputData: string;
  outputData: string;
  status: string;
}

export interface CreatedChildConnection {
  id: string;
  workflowId: string;
  sourceNodeId: string;
  sourcePort: string;
  targetNodeId: string;
  targetPort: string;
}

export interface NodeContext {
  node: NodeRecord;
  config: NodeConfig;
  upstreamOutputs: ReadonlyArray<UpstreamOutput>;
  llm?: LLMSettings;
  slotLlmSettings?: Record<number, LLMSettings>;
  customPrompts?: Record<string, string>;
  signal?: AbortSignal;
  onChunk?: (accumulatedText: string) => void;
  emitStatus: (
    status: string,
    extra?: Record<string, unknown>,
  ) => Promise<void>;
}

export interface NodeExecutionResult {
  output: string;
  createdChildNodes?: CreatedChildNode[];
  createdChildConnections?: CreatedChildConnection[];
}

export interface NodeExecutor {
  type: string;
  category: "data" | "function";
  requiresLLM: boolean;
  execute(ctx: NodeContext): Promise<NodeExecutionResult>;
}

export function defineNode(spec: NodeExecutor): NodeExecutor {
  return spec;
}

export interface ExecutionResult {
  completed: Map<string, string>;
  createdChildNodes: CreatedChildNode[];
  createdChildConnections: CreatedChildConnection[];
}
