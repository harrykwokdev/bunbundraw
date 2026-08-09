import { useState, useCallback, useEffect } from 'react';
import { useSettingsStore, type LLMConfig, type ConfigStatus } from '@/store/settings-store';
import { getModule, DEFAULT_SYSTEM_PROMPTS } from '@researchflow/shared';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';

// SettingsPanel takes no positional props — gear button is fixed bottom-left.

const PROMPT_MODULES = [
  { type: 'analyze', label: '分析' },
  { type: 'summarize', label: '综述' },
  { type: 'idea-gen', label: 'Idea生成' },
  { type: 'evaluate', label: '评估' },
  { type: 'decide', label: '决策' },
];

// Default system prompts come from the single source of truth in
// @researchflow/shared, so the template editor shows (and "restores") exactly
// what the engine actually runs — including the prompt-injection safety note.
const DEFAULT_PROMPTS = DEFAULT_SYSTEM_PROMPTS;

const TEMPLATES = [
  { label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
  { label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'Claude', provider: 'anthropic', baseUrl: '', model: 'claude-sonnet-4-20250514' },
  { label: 'Ollama', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3' },
];

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '7px 10px',
  borderRadius: 6,
  border: '1px solid #e2e8f0',
  fontSize: 11,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  outline: 'none',
  backgroundColor: '#ffffff',
  color: '#334155',
};

function ConfigCard({ config, onUpdate, onRemove }: {
  config: LLMConfig;
  onUpdate: (updates: Partial<LLMConfig>) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(!config.apiKey);
  const status = useSettingsStore((s) => s.configStatus[config.id] ?? 'unknown');
  const errorMsg = useSettingsStore((s) => s.configError[config.id] ?? '');
  const setConfigStatus = useSettingsStore((s) => s.setConfigStatus);

  const providerLabel = config.provider === 'anthropic' ? 'Anthropic' : config.provider || 'OpenAI';

  const dotColor: Record<ConfigStatus, string> = {
    unknown: '#cbd5e1',
    testing: '#fbbf24',
    ok: '#22c55e',
    error: '#ef4444',
  };

  const statusLabel: Record<ConfigStatus, string> = {
    unknown: '',
    testing: '检测中...',
    ok: '连接正常',
    error: '连接失败',
  };

  const handleTest = useCallback(async () => {
    if (!config.apiKey || !config.model) return;
    setConfigStatus(config.id, 'testing');
    try {
      const res = await fetch('/api/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: config.provider,
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setConfigStatus(config.id, 'ok');
      } else {
        setConfigStatus(config.id, 'error', data.error || data.detail || `HTTP ${res.status}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '网络错误';
      setConfigStatus(config.id, 'error', msg);
    }
  }, [config.id, config.provider, config.baseUrl, config.apiKey, config.model, setConfigStatus]);

  return (
    <div
      style={{
        borderRadius: 8,
        border: '1.5px solid #e2e8f0',
        backgroundColor: '#ffffff',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '8px 10px',
          gap: 8,
        }}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? '收起' : '展开'} ${providerLabel} 配置`}
          onClick={() => setExpanded(!expanded)}
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            backgroundColor: 'transparent',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            textAlign: 'left',
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          <span style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: dotColor[status],
            flexShrink: 0,
          }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#1e293b', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>{providerLabel}</span>
              <span style={{ color: '#94a3b8', fontWeight: 400 }}>·</span>
              <span style={{ color: '#64748b', fontWeight: 400 }}>{config.model || '未设置'}</span>
            </div>
            {config.baseUrl && (
              <div style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {config.baseUrl}
              </div>
            )}
          </div>
          {status !== 'unknown' && (
            <span style={{
              fontSize: 9,
              color: status === 'ok' ? '#16a34a' : status === 'error' ? '#dc2626' : '#d97706',
              fontWeight: 500,
              flexShrink: 0,
            }}>
              {statusLabel[status]}
            </span>
          )}
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(); }}
          aria-label={`删除 ${providerLabel} 配置`}
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            border: 'none',
            backgroundColor: 'transparent',
            color: '#cbd5e1',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 14,
            flexShrink: 0,
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.backgroundColor = '#fef2f2'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = '#cbd5e1'; e.currentTarget.style.backgroundColor = 'transparent'; }}
        >
          🗑
        </button>
      </div>

      {expanded && (
        <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 8 }} onClick={(e) => e.stopPropagation()}>
          <div>
            <label style={{ fontSize: 10, color: '#94a3b8', display: 'block', marginBottom: 2, fontWeight: 500 }}>提供商</label>
            <input
              type="text"
              placeholder="openai / anthropic"
              value={config.provider}
              onChange={(e) => onUpdate({ provider: e.target.value })}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={{ fontSize: 10, color: '#94a3b8', display: 'block', marginBottom: 2, fontWeight: 500 }}>Base URL</label>
            <input
              type="text"
              placeholder="https://api.openai.com/v1"
              value={config.baseUrl}
              onChange={(e) => onUpdate({ baseUrl: e.target.value })}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={{ fontSize: 10, color: '#94a3b8', display: 'block', marginBottom: 2, fontWeight: 500 }}>API Key</label>
            <input
              type="password"
              placeholder="sk-..."
              value={config.apiKey}
              onChange={(e) => onUpdate({ apiKey: e.target.value })}
              style={{ ...inputStyle, border: `1px solid ${config.apiKey ? '#22c55e' : '#e2e8f0'}` }}
            />
          </div>
          <div>
            <label style={{ fontSize: 10, color: '#94a3b8', display: 'block', marginBottom: 2, fontWeight: 500 }}>模型</label>
            <input
              type="text"
              placeholder="gpt-4o / deepseek-chat ..."
              value={config.model}
              onChange={(e) => onUpdate({ model: e.target.value })}
              style={inputStyle}
            />
          </div>

          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
            {TEMPLATES.map((t) => (
              <button
                key={t.label}
                onClick={() => onUpdate({ provider: t.provider, baseUrl: t.baseUrl, model: t.model })}
                style={{
                  padding: '3px 8px',
                  borderRadius: 4,
                  fontSize: 10,
                  cursor: 'pointer',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                  color: '#475569',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            onClick={handleTest}
            disabled={!config.apiKey || !config.model || status === 'testing'}
            style={{
              width: '100%',
              padding: '6px 0',
              borderRadius: 6,
              border: `1px solid ${status === 'ok' ? '#22c55e40' : status === 'error' ? '#ef444440' : '#e2e8f0'}`,
              backgroundColor: status === 'ok' ? '#f0fdf4' : status === 'error' ? '#fef2f2' : '#f8fafc',
              color: status === 'ok' ? '#16a34a' : status === 'error' ? '#dc2626' : '#475569',
              fontSize: 11,
              fontWeight: 600,
              cursor: !config.apiKey || !config.model || status === 'testing' ? 'not-allowed' : 'pointer',
              opacity: !config.apiKey || !config.model ? 0.4 : 1,
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              transition: 'all 0.15s',
            }}
          >
            {status === 'testing' ? '⏳ 检测中...' : status === 'ok' ? '✓ 连接正常' : status === 'error' ? '✗ 重新检测' : '▸ 检测连接'}
          </button>

          {status === 'error' && errorMsg && (
            <div style={{
              fontSize: 10,
              color: '#dc2626',
              backgroundColor: '#fef2f2',
              padding: '4px 8px',
              borderRadius: 4,
              border: '1px solid #fecaca',
              wordBreak: 'break-all',
            }}>
              {errorMsg}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'models' | 'prompts'>('models');
  const [editingModule, setEditingModule] = useState<string | null>(null);
  const settings = useSettingsStore((s) => s.settings);
  const addConfig = useSettingsStore((s) => s.addConfig);
  const updateConfig = useSettingsStore((s) => s.updateConfig);
  const removeConfig = useSettingsStore((s) => s.removeConfig);
  const updatePromptTemplate = useSettingsStore((s) => s.updatePromptTemplate);
  const init = useSettingsStore((s) => s.init);

  useEffect(() => {
    init();
  }, [init]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setEditingModule(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const handleToggle = () => {
    setOpen(!open);
  };

  const hasAnyKey = settings.configs.some((c) => c.apiKey);

  const tabStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: '10px 0',
    fontSize: 12,
    fontWeight: 500,
    textAlign: 'center',
    cursor: 'pointer',
    border: 'none',
    backgroundColor: 'transparent',
    color: active ? 'var(--rf-text)' : 'var(--rf-text-dim)',
    borderBottom: active ? '2px solid var(--rf-info)' : '2px solid transparent',
    fontFamily: 'inherit',
    transition: 'color var(--rf-duration) var(--rf-ease), border-color var(--rf-duration) var(--rf-ease)',
  });

  return (
    <>
      {/* Settings gear sits in the bottom-RIGHT corner at a fixed position.
          When NodeDetail slides in from the right, it naturally covers this
          button — that's the desired behavior. Bottom-left is reserved for
          the future minimap / global node overview. */}
      <button
        onClick={handleToggle}
        title="设置"
        aria-label="打开设置"
        aria-expanded={open}
        style={{
          position: 'fixed',
          bottom: 16,
          right: 16,
          // Below NodeDetail (z=1000) so the panel covers the gear when open.
          // Still above tldraw canvas.
          zIndex: 900,
          width: 40,
          height: 40,
          borderRadius: 10,
          backgroundColor: hasAnyKey ? 'var(--rf-bg)' : 'var(--rf-warning-bg)',
          border: `1px solid ${hasAnyKey ? 'var(--rf-border)' : 'rgba(245, 158, 11, 0.4)'}`,
          boxShadow: 'var(--rf-shadow-md)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 16,
          color: hasAnyKey ? 'var(--rf-text-muted)' : 'var(--rf-warning)',
          transition: 'background-color var(--rf-duration) var(--rf-ease), transform var(--rf-duration) var(--rf-ease)',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.backgroundColor = hasAnyKey ? 'var(--rf-surface)' : '#fde68a';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.backgroundColor = hasAnyKey ? 'var(--rf-bg)' : 'var(--rf-warning-bg)';
        }}
      >
        ⚙
      </button>

      {open && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 1200, backgroundColor: 'rgba(15, 23, 42, 0.18)' }}
            onClick={() => { setOpen(false); setEditingModule(null); }}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="设置"
            style={{
              position: 'fixed',
              bottom: 70,
              right: 12,
              zIndex: 1300,
              width: 'min(480px, calc(100vw - 24px))',
              height: 'calc(100vh - 100px)',
              maxHeight: 'calc(100vh - 100px)',
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: 'var(--rf-bg)',
              borderRadius: 12,
              border: '1px solid var(--rf-border)',
              boxShadow: 'var(--rf-shadow-lg)',
              overflow: 'hidden',
              fontFamily: 'var(--rf-font-sans)',
            }}
          >
            <div style={{ display: 'flex', borderBottom: '1px solid #f1f5f9', flexShrink: 0 }}>
              <button style={tabStyle(tab === 'models')} onClick={() => { setTab('models'); setEditingModule(null); }}>
                模型配置
              </button>
              <button style={tabStyle(tab === 'prompts')} onClick={() => { setTab('prompts'); setEditingModule(null); }}>
                提示词模板
              </button>
            </div>

            {tab === 'models' && (
              <>
                <ScrollableContainer contentStyle={{ padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {settings.configs.length === 0 && (
                    <div style={{ padding: '20px 0', textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>
                      点击下方 + 添加第一个配置
                    </div>
                  )}
                  {settings.configs.map((cfg) => (
                    <ConfigCard
                      key={cfg.id}
                      config={cfg}
                      onUpdate={(updates) => updateConfig(cfg.id, updates)}
                      onRemove={() => removeConfig(cfg.id)}
                    />
                  ))}
                </ScrollableContainer>

                <div style={{ padding: '10px 16px', borderTop: '1px solid #f1f5f9', flexShrink: 0 }}>
                  <button
                    onClick={() => addConfig()}
                    style={{
                      width: '100%',
                      padding: '8px',
                      borderRadius: 8,
                      border: '1.5px dashed #cbd5e1',
                      backgroundColor: '#fafafa',
                      color: '#64748b',
                      fontSize: 14,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      fontWeight: 600,
                      fontFamily: 'inherit',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#3b82f6'; e.currentTarget.style.color = '#3b82f6'; e.currentTarget.style.backgroundColor = '#eff6ff'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#cbd5e1'; e.currentTarget.style.color = '#64748b'; e.currentTarget.style.backgroundColor = '#fafafa'; }}
                  >
                    <span style={{ fontSize: 16 }}>+</span>
                    <span style={{ fontSize: 12 }}>添加配置</span>
                  </button>
                </div>
              </>
            )}

            {tab === 'prompts' && (
              <>
                {editingModule ? (
                  <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderBottom: '1px solid #f1f5f9', flexShrink: 0 }}>
                      <button
                        onClick={() => setEditingModule(null)}
                        style={{ border: 'none', backgroundColor: 'transparent', cursor: 'pointer', fontSize: 14, color: '#64748b', padding: '2px 6px' }}
                      >
                        ←
                      </button>
                      <span style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>
                        {(() => { try { return getModule(editingModule).label; } catch { return editingModule; } })()} 系统提示词
                      </span>
                      <button
                        onClick={() => updatePromptTemplate(editingModule, '')}
                        style={{
                          marginLeft: 'auto',
                          fontSize: 10,
                          padding: '3px 8px',
                          borderRadius: 4,
                          border: '1px solid #e2e8f0',
                          backgroundColor: '#f8fafc',
                          color: '#64748b',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        恢复默认
                      </button>
                    </div>
                    <textarea
                      value={settings.promptTemplates[editingModule] ?? DEFAULT_PROMPTS[editingModule] ?? ''}
                      onChange={(e) => updatePromptTemplate(editingModule, e.target.value)}
                      style={{
                        flex: '1 1 0%',
                        padding: '12px 16px',
                        border: 'none',
                        outline: 'none',
                        resize: 'none',
                        fontSize: 11,
                        lineHeight: 1.6,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        color: '#334155',
                        backgroundColor: '#fafafa',
                        minHeight: 300,
                      }}
                    />
                  </div>
                ) : (
                  <ScrollableContainer contentStyle={{ padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6, lineHeight: 1.5 }}>
                      点击任意模块编辑其系统提示词。留空则使用默认模板。
                    </div>
                    {PROMPT_MODULES.map((mod) => {
                      const hasCustom = !!settings.promptTemplates[mod.type];
                      let modIcon = '⚙';
                      let modColor = '#6366f1';
                      try {
                        const m = getModule(mod.type);
                        modIcon = m.icon;
                        modColor = m.color;
                      } catch {}
                      return (
                        <button
                          key={mod.type}
                          onClick={() => setEditingModule(mod.type)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '10px 12px',
                            borderRadius: 8,
                            border: '1px solid #e2e8f0',
                            backgroundColor: '#ffffff',
                            cursor: 'pointer',
                            width: '100%',
                            textAlign: 'left',
                            fontFamily: 'inherit',
                            transition: 'all 0.15s',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f8fafc'; e.currentTarget.style.borderColor = modColor + '40'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#ffffff'; e.currentTarget.style.borderColor = '#e2e8f0'; }}
                        >
                          <span style={{ fontSize: 16, flexShrink: 0 }}>{modIcon}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, color: '#1e293b' }}>{mod.label}</div>
                            <div style={{
                              fontSize: 10,
                              color: '#94a3b8',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: 2,
                            }}>
                              {(settings.promptTemplates[mod.type] || DEFAULT_PROMPTS[mod.type] || '').slice(0, 80)}...
                            </div>
                          </div>
                          {hasCustom && (
                            <span style={{
                              fontSize: 9,
                              padding: '2px 6px',
                              borderRadius: 4,
                              backgroundColor: '#eff6ff',
                              color: '#2563eb',
                              fontWeight: 600,
                              flexShrink: 0,
                            }}>
                              已自定义
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </ScrollableContainer>
                )}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
