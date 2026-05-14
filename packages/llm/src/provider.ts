import { streamText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { ZodType } from 'zod';
import type { LLMProvider, ChatMessage } from '@researchflow/shared';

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

function getModel(options: StreamOptions) {
  const modelId = options.model ?? 'gpt-4o';
  if (options.provider === 'anthropic') {
    return createAnthropic({
      apiKey: options.apiKey || undefined,
    })(modelId);
  }
  const provider = createOpenAI({
    apiKey: options.apiKey || undefined,
    baseURL: options.baseUrl || undefined,
  });
  return provider.chat(modelId);
}

export async function* streamChat(
  options: StreamOptions,
): AsyncGenerator<string> {
  const model = getModel(options);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  if (options.abortSignal) {
    options.abortSignal.addEventListener('abort', () => controller.abort());
  }

  let result;
  try {
    result = streamText({
      model,
      messages: options.messages,
      maxOutputTokens: options.maxTokens,
      temperature: options.temperature,
      abortSignal: controller.signal,
    });

    let receivedAny = false;
    const stream = result.textStream;
    for await (const chunk of stream) {
      if (!receivedAny) {
        receivedAny = true;
        clearTimeout(timeout);
      }
      yield chunk;
    }

    if (!receivedAny) {
      const finalText = await result.text;
      if (finalText?.trim()) {
        yield finalText;
      } else {
        throw new Error('LLM returned empty response');
      }
    }
  } catch (err) {
    if (err instanceof Error) {
      const aiErr = err as unknown as Record<string, unknown>;
      if (aiErr.statusCode || aiErr.responseBody) {
        console.error('[streamChat] API error:', {
          statusCode: aiErr.statusCode,
          url: aiErr.url,
          responseBody: typeof aiErr.responseBody === 'string' ? aiErr.responseBody.slice(0, 500) : JSON.stringify(aiErr.responseBody)?.slice(0, 500),
          message: err.message?.slice(0, 200),
        });
      }
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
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
