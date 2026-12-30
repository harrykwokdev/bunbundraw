import { streamText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { ZodType } from 'zod';
import { MODEL_PRESETS, presetFor, type LLMProvider, type ChatMessage } from '@researchflow/shared';

export type { LLMProvider, ChatMessage };

export interface StreamOptions {
  provider: LLMProvider;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 60_000;

// Bind each model request to the configured endpoint, including when an upstream sends a redirect.
const modelFetch: typeof fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => fetch(input, { ...init, redirect: 'error' }),
  { preconnect: fetch.preconnect },
);

function getModel(options: StreamOptions) {
  const preset = presetFor(options);
  const modelId = options.model || preset?.models[0] || MODEL_PRESETS[0].models[0];
  if (options.provider === 'anthropic') {
    return createAnthropic({
      fetch: modelFetch,
      apiKey: options.apiKey || undefined,
      baseURL: options.baseUrl || undefined,
    })(modelId);
  }
  const provider = createOpenAI({
    fetch: modelFetch,
    apiKey: options.apiKey || undefined,
    baseURL: options.baseUrl || undefined,
  });
  if (preset?.id === 'openai' && /^gpt-[6-9]/.test(modelId)) return provider.responses(modelId);
  return provider.chat(modelId);
}

export async function* streamChat(
  options: StreamOptions,
): AsyncGenerator<string> {
  const model = getModel(options);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const signal = options.abortSignal
    ? AbortSignal.any([controller.signal, options.abortSignal])
    : controller.signal;

  try {
    signal.throwIfAborted();
    const system = options.messages[0]?.role === 'system' ? options.messages[0].content : undefined;
    const result = streamText({
      model,
      system,
      messages: system === undefined ? options.messages : options.messages.slice(1),
      maxOutputTokens: options.maxTokens,
      temperature: options.temperature,
      abortSignal: signal,
      maxRetries: 0,
      onError: () => {}, // Handle errors below without logging request bodies or keys.
      providerOptions: presetFor(options)?.id === 'openai' ? { openai: { store: false } } : undefined,
    });

    let received = false;
    let truncated = false;
    for await (const event of result.fullStream) {
      if (event.type === 'error') throw event.error;
      if (event.type === 'finish') truncated = event.finishReason === 'length';
      if (event.type !== 'text-delta') continue;
      if (event.text.trim()) received = true;
      yield event.text;
    }
    signal.throwIfAborted();
    if (truncated) throw new Error('模型输出达到长度上限，请缩小研究范围或换用其他模型');
    if (!received) throw new Error('模型未返回正文，请检查模型版本或切换到非推理模型');
  } catch (err) {
    if (options.abortSignal?.aborted) throw options.abortSignal.reason;
    if (controller.signal.aborted) throw new Error('模型响应超时，请稍后重试或缩小研究范围', { cause: err });
    throw new Error(modelError(err, options.apiKey), { cause: err });
  } finally {
    clearTimeout(timeout);
  }
}

export function modelError(error: unknown, key?: string) {
  const status = (error as { statusCode?: number })?.statusCode;
  const msg = error instanceof Error ? error.message : '模型服务请求失败';
  const clean = (key ? msg.replaceAll(key, '***') : msg)
    .replace(/api key: \*+\w+/gi, 'API Key: ***')
    .replace(/(?:bearer\s+|sk-|tp-|api[_-]?key[=: ]+)[a-z0-9_.-]{5,}/gi, '***').slice(0, 220);
  const hint = status === 401 || status === 403 ? '请核对密钥、服务地址与模型权限'
    : status === 404 ? '请核对模型 ID 和接口地址'
    : status === 429 ? '请检查请求频率和可用额度' : '';
  return [status && 'HTTP ' + status, hint, clean].filter(Boolean).join(' · ');
}

export async function generateStructured<T>(
  options: StreamOptions & { schema: ZodType<T> },
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { generateObject } = await import('ai');
    const model = getModel(options);
    const result = await generateObject({
      model,
      messages: options.messages,
      maxOutputTokens: options.maxTokens,
      temperature: options.temperature,
      schema: options.schema,
      abortSignal: controller.signal,
    });
    clearTimeout(timeout);
    return result.object as T;
  } finally {
    clearTimeout(timeout);
  }
}
