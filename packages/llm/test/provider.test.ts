import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { listModels, streamChat, testConnection } from '../src';
import { modelError } from '../src/provider';
import { MODEL_PRESETS, modelConnection, readyModel } from '@researchflow/shared';

afterEach(() => mock.restore());

const flash = { provider: 'openai' as const, baseUrl: 'https://api.deepseek.com', apiKey: 'test-value', model: 'deepseek-flash' };

describe('provider requests', () => {
  it('reads account models from the original endpoint, disallows redirects and removes duplicates', async () => {
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }, { id: 'deepseek-flash' }],
    }));
    expect(await listModels(flash)).toEqual(['deepseek-flash', 'deepseek-v4-pro']);
    expect(request.mock.calls[0][0]).toBe('https://api.deepseek.com/models');
    expect(request.mock.calls[0][1]?.redirect).toBe('error');
    expect(new Headers(request.mock.calls[0][1]?.headers).get('authorization')).toBe('Bearer test-value');
    await expect(listModels({ ...flash, baseUrl: 'https://api.deepseek.com.other.test/v1' })).rejects.toThrow('自定义');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('uses the compatible chat endpoint and does not force temperature or storage flags', async () => {
    const frame = { id: 's', model: flash.model, created: 1, object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] };
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } }),
    );
    await testConnection(flash);
    expect(String(request.mock.calls[0][0])).toBe('https://api.deepseek.com/chat/completions');
    const body = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(body.model).toBe('deepseek-flash');
    expect(body.temperature).toBeUndefined();
    expect(body.store).toBeUndefined();
  });

  it('reports failed authentication without returning credentials or raw response bodies', async () => {
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      error: { message: 'API key: ****725b is invalid, test-value', code: 'bad_key', type: 'authentication_error' },
    }, { status: 401 }));
    await expect(testConnection(flash)).rejects.toThrow('401');
    expect(request).toHaveBeenCalledTimes(1);
    const msg = modelError(new Error('API key: ****abcd invalid, test-value'), flash.apiKey);
    expect(msg).not.toContain('abcd');
    expect(msg).not.toContain(flash.apiKey);
  });

  it('uses Responses for current OpenAI presets and Messages for Claude', async () => {
    const request = spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(new Response('', { status: 401 }));
    for (const preset of MODEL_PRESETS.filter((p) => ['openai', 'claude'].includes(p.id))) {
      const config = modelConnection({ ...preset, model: preset.models[0], apiKey: 'test-key' });
      await expect(Array.fromAsync(streamChat({ ...config, messages: [{ role: 'user', content: 'Hello' }] }))).rejects.toThrow();
    }
    expect(request.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://api.openai.com/v1/responses', 'https://api.anthropic.com/v1/messages',
    ]);
  });

  it('allows keyless local Ollama without turning off credential checks for external services', () => {
    const local = { ...flash, apiKey: '', baseUrl: 'http://localhost:11434/v1', model: 'qwen3.5:4b' };
    expect(readyModel(local)).toBe(true);
    expect(modelConnection(local).apiKey).toBe('ollama');
    expect(readyModel({ ...local, baseUrl: 'https://other.test' })).toBe(false);
  });
});
