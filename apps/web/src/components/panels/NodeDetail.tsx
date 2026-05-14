'use client';

import { useRef, useEffect } from 'react';
import { getModule } from '@researchflow/shared';
import { panelContentStyle } from '@/components/canvas/shapes/shared';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';
import type { WorkflowNode } from '@/store/workflow-store';
import { STATUS_CONFIG } from '@/components/canvas/shapes/shared';
import { parseLLMOutput, type AnalyzeOutput, type SummarizeOutput, type IdeaItem, type EvaluateItem, type DecideOutput } from '@researchflow/agent-runtime/output-parser';
import { AnalyzeResult, SummarizeResult, IdeaGenResult, EvaluateResult, DecideResult } from './ResultRenderers';
import { useSettingsStore } from '@/store/settings-store';
import { useShallow } from 'zustand/react/shallow';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const mdStyles: Record<string, React.CSSProperties> = {
  h1: { fontSize: 16, fontWeight: 700, color: '#1e293b', margin: '12px 0 6px' },
  h2: { fontSize: 14, fontWeight: 700, color: '#1e293b', margin: '10px 0 5px' },
  h3: { fontSize: 13, fontWeight: 600, color: '#334155', margin: '8px 0 4px' },
  p: { fontSize: 12, lineHeight: 1.7, color: '#475569', margin: '4px 0' },
  li: { fontSize: 12, lineHeight: 1.7, color: '#475569', marginLeft: 16 },
  code: { fontSize: 11, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', backgroundColor: '#f1f5f9', padding: '1px 4px', borderRadius: 3 },
  pre: { fontSize: 11, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', backgroundColor: '#f1f5f9', padding: '8px 10px', borderRadius: 6, overflow: 'auto', margin: '6px 0' },
  blockquote: { borderLeft: '3px solid #cbd5e1', paddingLeft: 10, margin: '6px 0', color: '#64748b' },
  strong: { fontWeight: 600, color: '#1e293b' },
};

function MarkdownContent({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: ({ children }) => <div style={mdStyles.h1}>{children}</div>,
        h2: ({ children }) => <div style={mdStyles.h2}>{children}</div>,
        h3: ({ children }) => <div style={mdStyles.h3}>{children}</div>,
        p: ({ children }) => <p style={mdStyles.p}>{children}</p>,
        li: ({ children }) => <li style={mdStyles.li}>{children}</li>,
        code: ({ children, className }) => {
          if (className) {
            return <pre style={mdStyles.pre}><code>{children}</code></pre>;
          }
          return <code style={mdStyles.code}>{children}</code>;
        },
        pre: ({ children }) => <div style={mdStyles.pre}>{children}</div>,
        blockquote: ({ children }) => <blockquote style={mdStyles.blockquote}>{children}</blockquote>,
        strong: ({ children }) => <strong style={mdStyles.strong}>{children}</strong>,
        ul: ({ children }) => <ul style={{ margin: '4px 0', paddingLeft: 20 }}>{children}</ul>,
        ol: ({ children }) => <ol style={{ margin: '4px 0', paddingLeft: 20 }}>{children}</ol>,
      }}
    >
      {content}
    </Markdown>
  );
}

function useLlmConfigs() {
  return useSettingsStore(
    useShallow((s: { settings: { configs: Array<{ id: string; apiKey: string; provider: string; baseUrl: string; model: string }> } }) =>
      s.settings.configs.filter((c: { apiKey: string }) => c.apiKey)
    )
  );
}

const RESEARCH_STYLES = [
  '基础理论',
  '应用研究',
  '实验验证',
  '综述调研',
  '跨学科创新',
  '技术转化',
];

interface IdeaSlotData {
  style: string;
  llmConfigId?: string;
}

function IdeaSlotsPanel({
  slots,
  onChange,
}: {
  slots: IdeaSlotData[];
  onChange: (slots: IdeaSlotData[]) => void;
}) {
  const llmConfigs = useLlmConfigs();

  const addSlot = () => {
    const defaultLlmId = llmConfigs.length > 0 ? llmConfigs[0].id : undefined;
    onChange([...slots, { style: RESEARCH_STYLES[0], llmConfigId: defaultLlmId }]);
  };

  const removeSlot = (index: number) => {
    onChange(slots.filter((_, i) => i !== index));
  };

  const updateSlot = (index: number, updates: Partial<IdeaSlotData>) => {
    const next = [...slots];
    next[index] = { ...next[index], ...updates };
    onChange(next);
  };

  return (
    <div style={{ marginBottom: 14 }}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: '#94a3b8',
          letterSpacing: '0.5px',
          marginBottom: 8,
          textTransform: 'uppercase',
        }}
      >
        Idea 配置（{slots.length} 个）
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {slots.map((slot, i) => {
          const isCustom = slot.style !== '' && !RESEARCH_STYLES.includes(slot.style);
          const selectedLlm = llmConfigs.find((c) => c.id === slot.llmConfigId);
          return (
            <div
              key={i}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    fontSize: 11,
                    color: '#f59e0b',
                    fontWeight: 700,
                    flexShrink: 0,
                    width: 18,
                  }}
                >
                  #{i + 1}
                </span>
                {isCustom ? (
                  <input
                    type="text"
                    value={slot.style}
                    onChange={(e) => updateSlot(i, { style: e.target.value })}
                    placeholder="输入自定义风格..."
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      borderRadius: 4,
                      border: '1px solid #cbd5e1',
                      fontSize: 11,
                      fontFamily: 'inherit',
                      outline: 'none',
                      color: '#1e293b',
                      backgroundColor: '#fff',
                    }}
                  />
                ) : (
                  <select
                    value={slot.style}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        updateSlot(i, { style: '' });
                      } else {
                        updateSlot(i, { style: e.target.value });
                      }
                    }}
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      borderRadius: 4,
                      border: '1px solid #cbd5e1',
                      fontSize: 11,
                      fontFamily: 'inherit',
                      outline: 'none',
                      color: '#1e293b',
                      backgroundColor: '#fff',
                      cursor: 'pointer',
                      appearance: 'none',
                      WebkitAppearance: 'none',
                      backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%2394a3b8'/%3E%3C/svg%3E")`,
                      backgroundRepeat: 'no-repeat',
                      backgroundPosition: 'right 6px center',
                      paddingRight: 20,
                    }}
                  >
                    {RESEARCH_STYLES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                    <option value="__custom__">自定义...</option>
                  </select>
                )}
                <button
                  onClick={() => removeSlot(i)}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 4,
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: '#cbd5e1',
                    cursor: 'pointer',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    fontFamily: 'inherit',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#ef4444';
                    e.currentTarget.style.backgroundColor = '#fef2f2';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = '#cbd5e1';
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 24 }}>
                <span style={{ fontSize: 10, color: '#94a3b8', flexShrink: 0 }}>模型</span>
                <select
                  value={slot.llmConfigId || ''}
                  onChange={(e) => updateSlot(i, { llmConfigId: e.target.value || undefined })}
                  style={{
                    flex: 1,
                    padding: '3px 6px',
                    borderRadius: 4,
                    border: `1px solid ${selectedLlm ? '#cbd5e1' : '#fbbf2460'}`,
                    fontSize: 10,
                    fontFamily: 'inherit',
                    outline: 'none',
                    color: selectedLlm ? '#475569' : '#b45309',
                    backgroundColor: selectedLlm ? '#fff' : '#fffbeb',
                    cursor: 'pointer',
                    appearance: 'none',
                    WebkitAppearance: 'none',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='${selectedLlm ? '%2394a3b8' : '%23b45309'}'/%3E%3C/svg%3E")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'right 6px center',
                    paddingRight: 18,
                  }}
                >
                  <option value="">选择模型...</option>
                  {llmConfigs.map((c) => {
                    const label = c.provider === 'anthropic' ? 'Claude' : c.provider;
                    return <option key={c.id} value={c.id}>{label}/{c.model}</option>;
                  })}
                </select>
              </div>
            </div>
          );
        })}
      </div>
      <button
        onClick={addSlot}
        style={{
          width: '100%',
          marginTop: 6,
          padding: '5px 0',
          borderRadius: 6,
          border: '1.5px dashed #cbd5e1',
          backgroundColor: '#fafafa',
          color: '#64748b',
          fontSize: 11,
          fontWeight: 600,
          cursor: 'pointer',
          fontFamily: 'inherit',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = '#f59e0b';
          e.currentTarget.style.color = '#f59e0b';
          e.currentTarget.style.backgroundColor = '#fffbeb';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = '#cbd5e1';
          e.currentTarget.style.color = '#64748b';
          e.currentTarget.style.backgroundColor = '#fafafa';
        }}
      >
        + 添加 Idea
      </button>
    </div>
  );
}

function IdeaGenConfigPanel({
  node,
  onUpdateConfig,
}: {
  node: WorkflowNode;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
}) {
  const llmConfigs = useLlmConfigs();
  const initialized = useRef(false);

  const existingSlots = Array.isArray(node.config.ideaSlots) && (node.config.ideaSlots as IdeaSlotData[]).length > 0
    ? (node.config.ideaSlots as IdeaSlotData[])
    : null;

  useEffect(() => {
    if (existingSlots || initialized.current) return;
    initialized.current = true;
    const defaultLlmId = llmConfigs.length > 0 ? llmConfigs[0].id : undefined;
    onUpdateConfig(node.id, {
      ...node.config,
      ideaSlots: [
        { style: '基础理论', llmConfigId: defaultLlmId },
        { style: '应用研究', llmConfigId: defaultLlmId },
        { style: '跨学科创新', llmConfigId: defaultLlmId },
      ],
    });
  }, [existingSlots, llmConfigs, node.config, node.id, onUpdateConfig]);

  if (!existingSlots) {
    return (
      <div style={{ marginBottom: 14, fontSize: 11, color: '#94a3b8', textAlign: 'center', padding: '10px 0' }}>
        初始化 Idea 配置...
      </div>
    );
  }

  return (
    <IdeaSlotsPanel
      slots={existingSlots}
      onChange={(newSlots) => {
        onUpdateConfig(node.id, { ...node.config, ideaSlots: newSlots });
      }}
    />
  );
}

interface NodeDetailProps {
  node: WorkflowNode;
  onClose: () => void;
  onExecute: (nodeId: string) => void;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
  updateNodeProps: (id: string, updates: Partial<WorkflowNode>) => void;
}

function DataPreview({ label, data, color }: { label: string; data: unknown; color?: string }) {
  if (data === undefined || data === null) return null;

  let display: string;
  if (typeof data === 'string') {
    display = data;
  } else {
    try {
      display = JSON.stringify(data, null, 2);
    } catch {
      display = String(data);
    }
  }

  if (!display) return null;

  return (
    <div style={{ marginBottom: 12 }}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: '#94a3b8',
          letterSpacing: '0.5px',
          marginBottom: 4,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <ScrollableContainer
        contentStyle={{
          margin: 0,
          padding: '10px 12px',
          borderRadius: 6,
          backgroundColor: '#f8fafc',
          border: '1px solid #e2e8f0',
          fontSize: 11,
          lineHeight: 1.6,
          color: color ?? '#334155',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
        }}
      >
        {display}
      </ScrollableContainer>
    </div>
  );
}

function StructuredOutput({ moduleType, outputData }: { moduleType: string; outputData: unknown }) {
  const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
  const parsed = parseLLMOutput(raw);

  if (moduleType === 'ask') {
    const text = parsed ? (typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2)) : raw;
    return (
      <div>
        <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.5px', marginBottom: 6, textTransform: 'uppercase' }}>
          回答结果
        </div>
        <div style={{ padding: '6px 0' }}>
          <MarkdownContent content={text} />
        </div>
      </div>
    );
  }

  if (!parsed) {
    return <DataPreview label="输出数据" data={outputData} color="#16a34a" />;
  }

  const renderMap: Record<string, React.ReactNode> = {
    analyze: <AnalyzeResult data={parsed as AnalyzeOutput} />,
    summarize: <SummarizeResult data={parsed as SummarizeOutput} />,
    'idea-gen': <IdeaGenResult data={parsed as IdeaItem[]} />,
    evaluate: <EvaluateResult data={parsed as EvaluateItem[]} />,
    decide: <DecideResult data={parsed as DecideOutput} />,
  };

  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.5px', marginBottom: 6, textTransform: 'uppercase' }}>
        分析结果
      </div>
      {renderMap[moduleType] || <DataPreview label="输出数据" data={outputData} color="#16a34a" />}
    </div>
  );
}

export function NodeDetail({ node, onClose, onExecute, onUpdateConfig, updateNodeProps }: NodeDetailProps) {
  let mod;
  try {
    mod = getModule(node.type);
  } catch {
    mod = null;
  }

  const statusCfg = STATUS_CONFIG[node.status] ?? STATUS_CONFIG.idle;

  const isDataModule = mod?.category === 'data';
  const isFunctionModule = mod?.category === 'function';
  const isBusy = node.status === 'running' || node.status === 'uploading';

  const handleConfigChange = (field: string, value: unknown) => {
    onUpdateConfig(node.id, { ...node.config, [field]: value });
  };

  return (
    <>
      <div
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          width: 320,
          height: '100vh',
          boxSizing: 'border-box',
          backgroundColor: '#ffffff',
          borderLeft: '1px solid #e2e8f0',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#1e293b',
        boxShadow: '-2px 0 8px rgba(0,0,0,0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '12px 14px',
          borderBottom: `2px solid ${mod?.color ?? '#6366f1'}`,
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 18 }}>{mod?.icon ?? '📦'}</span>
        <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: '#1e293b' }}>
          {mod?.label ?? node.type}
        </span>
        <span
          style={{
            fontSize: 9,
            padding: '2px 8px',
            borderRadius: 4,
            backgroundColor: statusCfg.bgColor,
            color: statusCfg.color,
            fontWeight: 600,
          }}
        >
          {statusCfg.label}
        </span>
        <button
          onClick={onClose}
          style={{
            background: '#f1f5f9',
            border: 'none',
            color: '#64748b',
            width: 24,
            height: 24,
            borderRadius: 6,
            cursor: 'pointer',
            fontSize: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'inherit',
          }}
        >
          ×
        </button>
      </div>

      <ScrollableContainer contentStyle={panelContentStyle()}>
        {mod?.description && !isFunctionModule && (
          <div
            style={{
              fontSize: 12,
              color: '#64748b',
              lineHeight: 1.5,
              marginBottom: 14,
            }}
          >
            {mod.description}
          </div>
        )}

        {node.type === 'idea-gen' && (
          <IdeaGenConfigPanel
            node={node}
            onUpdateConfig={onUpdateConfig}
          />
        )}

        {mod?.configurable && mod.configurable.length > 0 && node.type !== 'idea-gen' && (
          <div style={{ marginBottom: 14 }}>
            <div
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: '#94a3b8',
                letterSpacing: '0.5px',
                marginBottom: 8,
                textTransform: 'uppercase',
              }}
            >
              配置
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {mod.configurable.map((opt) => {
                const currentValue = node.config[opt.field] ?? opt.default ?? '';
                return (
                  <div key={opt.field}>
                    <label
                      style={{
                        display: 'block',
                        fontSize: 11,
                        color: '#64748b',
                        marginBottom: 3,
                        fontWeight: 500,
                      }}
                    >
                      {opt.label}
                    </label>
                    <input
                      type={opt.type === 'number' ? 'number' : 'text'}
                      value={String(currentValue)}
                      onChange={(e) =>
                        handleConfigChange(
                          opt.field,
                          opt.type === 'number' ? Number(e.target.value) : e.target.value
                        )
                      }
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        borderRadius: 6,
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        color: '#1e293b',
                        fontSize: 12,
                        fontFamily: 'inherit',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {node.errorMessage && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#dc2626',
              fontSize: 11,
              lineHeight: 1.5,
              marginBottom: 12,
            }}
          >
            {node.errorMessage}
          </div>
        )}

        {!isFunctionModule && node.type === 'pdf-input' && (() => {
          let pdfUrl = '';
          let pdfFileName = '';
          let pdfTextPreview = '';
          try {
            const parsed = typeof node.inputData === 'string' ? JSON.parse(node.inputData) : node.inputData;
            if (parsed?.filePath) {
              pdfUrl = `/api/files/${parsed.filePath}`;
              pdfFileName = parsed.fileName || '';
              pdfTextPreview = parsed.textPreview || '';
            }
          } catch {}
          if (!pdfUrl) return null;
          return (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.5px', marginBottom: 6, textTransform: 'uppercase' }}>
                PDF 预览
              </div>
              <div style={{ borderRadius: 8, border: '1px solid #e2e8f0', overflow: 'hidden', backgroundColor: '#f8fafc' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ fontSize: 14 }}>📄</span>
                  <span style={{ flex: 1, fontSize: 11, fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pdfFileName}
                  </span>
                  <button
                    onClick={() => window.open(pdfUrl, '_blank')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid #3b82f620',
                      backgroundColor: '#eff6ff',
                      color: '#2563eb',
                      fontSize: 10,
                      fontWeight: 600,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    ↗ 新窗口打开
                  </button>
                </div>
                <iframe
                  src={pdfUrl}
                  style={{ width: '100%', height: 400, border: 'none', display: 'block' }}
                />
                {pdfTextPreview && (
                  <div style={{ padding: '8px 10px', borderTop: '1px solid #f1f5f9' }}>
                    <div style={{ fontSize: 9, fontWeight: 600, color: '#94a3b8', marginBottom: 3, textTransform: 'uppercase' }}>
                      文本预览
                    </div>
                    <div style={{ fontSize: 10, lineHeight: 1.5, color: '#475569', wordBreak: 'break-all', maxHeight: 120, overflow: 'auto' }}>
                      {pdfTextPreview}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {!isFunctionModule && node.type !== 'pdf-input' && <DataPreview label="输入数据" data={node.inputData} />}

        {isFunctionModule && node.status === 'done' && node.outputData != null && (
          <StructuredOutput moduleType={node.type} outputData={node.outputData} />
        )}

        {isFunctionModule && (node.status === 'running' || node.status === 'queued') && (
          <div style={{ padding: '16px 0', textAlign: 'center' }}>
            <div style={{ color: '#2563eb', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
              {node.status === 'queued' ? '⏳ 排队中...' : '⏳ 运行中...'}
            </div>
            {node.outputData != null && (
              <div style={{
                textAlign: 'left',
                maxHeight: 200,
                overflow: 'auto',
                padding: '10px 12px',
                borderRadius: 6,
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                fontSize: 11,
                lineHeight: 1.6,
                color: '#475569',
                wordBreak: 'break-all',
                whiteSpace: 'pre-wrap',
              }}>
                {typeof node.outputData === 'string'
                  ? <MarkdownContent content={node.outputData} />
                  : JSON.stringify(node.outputData, null, 2)}
              </div>
            )}
          </div>
        )}

        {isFunctionModule && (!node.outputData || (node.status !== 'done' && node.status !== 'running' && node.status !== 'queued')) && !node.errorMessage && (
          <div style={{ padding: '20px 0', textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>
            点击下方「运行」按钮执行分析
          </div>
        )}
      </ScrollableContainer>

      <div
        style={{
          padding: '12px 14px',
          borderTop: '1px solid #f1f5f9',
          flexShrink: 0,
        }}
      >
        {isDataModule ? (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
              padding: '8px 16px',
              borderRadius: 8,
              backgroundColor: isBusy ? '#f5f3ff' : (mod?.color ?? '#3b82f6'),
              color: isBusy ? '#8b5cf6' : '#ffffff',
              border: 'none',
              fontSize: 12,
              fontWeight: 600,
              cursor: isBusy ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              opacity: isBusy ? 0.6 : 1,
            }}
          >
            {node.status === 'uploading' ? '⏳ 上传中...' : '📎 上传文件'}
            <input
              type="file"
              accept=".pdf,.txt,.md,.csv"
              style={{ display: 'none' }}
              disabled={isBusy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                updateNodeProps(node.id, { status: 'uploading' });
                try {
                  const formData = new FormData();
                  formData.append('file', file);
                  formData.append('nodeId', node.id);
                  const res = await fetch('/api/upload', { method: 'POST', body: formData });
                  if (!res.ok) throw new Error('Upload failed');
                  const data = await res.json();
                  updateNodeProps(node.id, {
                    inputData: { fileName: file.name, fileId: data.id, textPreview: data.textPreview, content: data.extractedText || data.textPreview || '' },
                    status: 'done',
                  });
                } catch (err) {
                  updateNodeProps(node.id, {
                    status: 'error',
                    errorMessage: err instanceof Error ? err.message : 'Upload failed',
                  });
                }
              }}
            />
          </label>
        ) : (
          <button
            onClick={() => onExecute(node.id)}
            disabled={node.status === 'running'}
            style={{
              width: '100%',
              padding: '8px 16px',
              borderRadius: 8,
              backgroundColor: node.status === 'running' ? '#dbeafe' : (mod?.color ?? '#3b82f6'),
              color: node.status === 'running' ? '#2563eb' : '#ffffff',
              border: 'none',
              fontSize: 12,
              fontWeight: 600,
              cursor: node.status === 'running' ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              opacity: node.status === 'running' ? 0.6 : 1,
            }}
          >
            {node.status === 'running' ? '⏳ 运行中...' : '▶ 运行'}
          </button>
        )}
      </div>
    </div>
    </>
  );
}
