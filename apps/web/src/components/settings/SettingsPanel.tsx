import { useState, useEffect } from 'react';
import { useSettingsStore } from '@/store/settings-store';
import { getModule, DEFAULT_SYSTEM_PROMPTS } from '@researchflow/shared';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';

import { ModelsPanel } from './ModelsPanel';

const PROMPT_MODULES = [
  { type: 'ask', label: '回答与证据' },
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

export function SettingsPanel({ open, setOpen }: { open: boolean; setOpen: (value: boolean) => void }) {
  const [tab, setTab] = useState<'models' | 'prompts'>('models');
  const [editingModule, setEditingModule] = useState<string | null>(null);
  const settings = useSettingsStore((s) => s.settings);
  const updatePromptTemplate = useSettingsStore((s) => s.updatePromptTemplate);
  const init = useSettingsStore((s) => s.init);

  useEffect(() => {
    init();
  }, [init]);

  useEffect(() => {
    if (!open) return;
    setTab('models');
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setEditingModule(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open, setOpen]);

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
              top: 58,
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
              <button className="rf-quiet" onClick={() => { setOpen(false); setEditingModule(null); }}>完成</button>
            </div>

            {tab === 'models' && <ModelsPanel />}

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
                        onClick={() => updatePromptTemplate(editingModule)}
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
