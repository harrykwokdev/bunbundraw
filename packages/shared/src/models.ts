/** A preset describes an endpoint, not an account's entitlements. Keep model IDs editable. */
export const MODEL_PRESETS = [
  { id: 'openai', label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'], docs: 'https://developers.openai.com/api/docs/models' },
  { id: 'claude', label: 'Claude', provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-2'],
    docs: 'https://platform.claude.com/docs/en/about-claude/models/overview' },
  { id: 'deepseek', label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com',
    models: ['deepseek-flash', 'deepseek-v4-pro'], docs: 'https://api-docs.deepseek.com/' },
  { id: 'mimo', label: '小米 MiMo', provider: 'openai', baseUrl: 'https://api.xiaomimimo.com/v1',
    models: ['mimo-v2.6-flash', 'mimo-v2.6-pro'], docs: 'https://mimo.mi.com/platform/docs/zh-CN/quick-start/model' },
  { id: 'mimo-plan', label: 'MiMo Token Plan · 国内', provider: 'openai', baseUrl: 'https://token-plan-cn.xiaomimimo.com/v1',
    models: ['mimo-v2.6-pro', 'mimo-v2.6-flash'], docs: 'https://mimo.mi.com/platform/docs/integration/tools-overview' },
  { id: 'gemini', label: 'Gemini', provider: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-helium', 'gemini-4-neon', 'gemini-4-carbon'], docs: 'https://ai.google.dev/gemini-api/docs/openai' },
  { id: 'ollama', label: 'Ollama · 本机', provider: 'openai', baseUrl: 'http://localhost:11434/v1',
    models: ['qwen3.5:4b', 'qwen3.5:9b', 'qwen3.5:2b'], docs: 'https://docs.ollama.com/openai' },
];

type Binding = { provider: string; baseUrl?: string };
export type ModelConnection = Binding & { apiKey: string; model: string };

export function presetFor(config: Binding) {
  const url = config.baseUrl?.trim().replace(/\/+$/, '');
  if (!url) {
    const id = config.provider === 'anthropic' ? 'claude' : config.provider;
    return MODEL_PRESETS.find((p) => p.id === id);
  }
  if (url === 'https://api.deepseek.com/v1') return MODEL_PRESETS.find((p) => p.id === 'deepseek');
  if (url === 'http://127.0.0.1:11434/v1') return MODEL_PRESETS.find((p) => p.id === 'ollama');
  return MODEL_PRESETS.find((p) => p.baseUrl === url);
}

export function readyModel(config: ModelConnection) {
  return !!config.model.trim() && (!!config.apiKey.trim() || presetFor(config)?.id === 'ollama');
}

export function modelConnection(config: ModelConnection) {
  const preset = presetFor(config);
  return {
    provider: config.provider === 'anthropic' ? 'anthropic' as const : 'openai' as const,
    baseUrl: config.baseUrl?.trim().replace(/\/+$/, '') || preset?.baseUrl,
    model: config.model.trim(),
    apiKey: config.apiKey.trim() || (preset?.id === 'ollama' ? 'ollama' : ''),
  };
}
