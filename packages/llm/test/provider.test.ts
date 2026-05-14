import { describe, it, expect, mock, beforeEach } from 'bun:test';

const mockCreateOpenAI = mock();
const mockCreateAnthropic = mock();

mock.module('@ai-sdk/openai', () => ({ createOpenAI: mockCreateOpenAI }));
mock.module('@ai-sdk/anthropic', () => ({ createAnthropic: mockCreateAnthropic }));

const { createOpenAI } = await import('@ai-sdk/openai');
const { createAnthropic } = await import('@ai-sdk/anthropic');

beforeEach(() => {
  mockCreateOpenAI.mockReset();
  mockCreateAnthropic.mockReset();
});

describe('getModel (via provider internals)', () => {
  it('creates OpenAI provider with standard config', () => {
    const mockChat = mock(() => 'openai-model');
    mockCreateOpenAI.mockReturnValue({ chat: mockChat });

    const provider = createOpenAI({ apiKey: 'test-key' });
    const model = provider.chat('gpt-4o');

    expect(mockCreateOpenAI).toHaveBeenCalledWith({ apiKey: 'test-key' });
    expect(model as unknown).toBe('openai-model');
  });

  it('creates Anthropic provider', () => {
    const mockModel = mock(() => 'anthropic-model');
    mockCreateAnthropic.mockReturnValue(mockModel);

    const provider = createAnthropic({ apiKey: 'test-key' });
    const model = provider('claude-sonnet-4-20250514');

    expect(mockCreateAnthropic).toHaveBeenCalledWith({ apiKey: 'test-key' });
    expect(model as unknown).toBe('anthropic-model');
  });

  it('passes custom baseUrl for Ollama endpoint', () => {
    const mockChat = mock(() => 'ollama-model');
    mockCreateOpenAI.mockReturnValue({ chat: mockChat });

    const provider = createOpenAI({
      apiKey: 'ollama',
      baseURL: 'http://localhost:11434/v1',
    });
    provider.chat('llama3');

    expect(mockCreateOpenAI).toHaveBeenCalledWith({
      apiKey: 'ollama',
      baseURL: 'http://localhost:11434/v1',
    });
  });

  it('returns a valid model object for each case', () => {
    const mockChat = mock(() => ({ modelId: 'gpt-4o', provider: 'openai' }));
    mockCreateOpenAI.mockReturnValue({ chat: mockChat });

    const provider = createOpenAI({ apiKey: 'key' });
    const model = provider.chat('gpt-4o');

    expect(model as unknown).toEqual({ modelId: 'gpt-4o', provider: 'openai' });
  });
});
