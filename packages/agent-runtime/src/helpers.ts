import { streamChat, type ChatMessage } from "@researchflow/llm";
import { aggregateInputs, truncateInputs, type InputItem } from "./aggregator";
import type { LLMSettings, NodeContext } from "./contracts";

export const LLM_TIMEOUT_MS = 60_000;

export async function collectStream(
  messages: ChatMessage[],
  ctx: NodeContext,
  llm: LLMSettings | undefined,
): Promise<string> {
  const provider =
    (llm?.provider as "openai" | "anthropic") ??
    (ctx.config.provider as "openai" | "anthropic") ??
    "openai";

  let result = "";
  let chunkCount = 0;

  for await (const chunk of streamChat({
    provider,
    model: llm?.model ?? ctx.config.model,
    apiKey: llm?.apiKey,
    baseUrl: llm?.baseUrl,
    messages,
    maxTokens: llm?.maxTokens ?? 4096,
    temperature: llm?.temperature ?? ctx.config.temperature ?? 0.7,
    timeoutMs: LLM_TIMEOUT_MS,
    abortSignal: ctx.signal,
  })) {
    result += chunk;
    chunkCount++;
    ctx.onChunk?.(result);
  }

  if (chunkCount === 0 || result.trim().length === 0) {
    throw new Error("模型返回为空，请检查 API Key 和模型配置");
  }

  return result;
}

export function getInputs(ctx: NodeContext): InputItem[] {
  const inputs = truncateInputs(aggregateInputs([...ctx.upstreamOutputs]));
  if (inputs.length === 0) {
    throw new Error("没有输入数据，请确保上游节点已连接且有输出");
  }
  return inputs;
}

export function requireApiKey(ctx: NodeContext, label = "API Key") {
  if (!ctx.llm?.apiKey) {
    throw new Error(`未配置 ${label}，请在设置中配置模型 API Key`);
  }
}
