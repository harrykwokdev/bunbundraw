import { modelConnection, presetFor, readyModel, type ModelConnection } from '@researchflow/shared';
import { streamChat, modelError } from './provider';

export async function testConnection(config: ModelConnection, signal?: AbortSignal) {
  if (!readyModel(config)) throw new Error('请填写模型和 API Key');
  const chunks = streamChat({
    ...modelConnection(config),
    messages: [{ role: 'user', content: 'Reply with only OK.' }],
    maxTokens: 512, timeoutMs: 30_000, abortSignal: signal,
  });
  for await (const chunk of chunks) {
    if (chunk.trim()) return;
  }
  throw new Error('模型没有返回正文');
}

/** Discovery is opt-in and limited to documented hosts. Never follow a credentialed redirect. */
export async function listModels(config: Omit<ModelConnection, 'model'>, signal?: AbortSignal) {
  const preset = presetFor(config);
  if (!preset) throw new Error('自定义地址请直接填写模型 ID');
  const { baseUrl, apiKey } = modelConnection({ ...config, model: '' });
  if (!apiKey) throw new Error('请先填写 API Key');
  const headers: Record<string, string> = preset.provider === 'anthropic'
    ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    : { Authorization: 'Bearer ' + apiKey };
  const timeout = AbortSignal.timeout(12_000);
  try {
    const response = await fetch(baseUrl + '/models', {
      headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error('HTTP ' + response.status + ' · 无法读取模型列表，可手动填写模型 ID');
    const { data } = await response.json() as { data?: { id: string }[] };
    const ids = Array.isArray(data) ? data.map((m) => m?.id).filter((id) =>
      typeof id === 'string' && id.length > 0 && id.length <= 200) : [];
    if (!ids.length) throw new Error('未返回可选模型，可手动填写模型 ID');
    return [...new Set(ids)].sort();
  } catch (error) {
    throw new Error(modelError(error, apiKey), { cause: error });
  }
}
