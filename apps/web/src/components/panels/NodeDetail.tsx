import { useRef, useEffect } from 'react';
import { getModule } from '@researchflow/shared';
import { panelContentStyle } from '@/components/canvas/shapes/shared';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { STATUS_CONFIG } from '@/components/canvas/shapes/shared';
import { parseLLMOutput, type AnalyzeOutput, type SummarizeOutput, type IdeaItem, type EvaluateItem, type DecideOutput, type CriticOutput } from '@researchflow/agent-runtime/output-parser';
import { AnalyzeResult, SummarizeResult, IdeaGenResult, EvaluateResult, DecideResult, CriticResult } from './ResultRenderers';
import { useSettingsStore } from '@/store/settings-store';
import { useShallow } from 'zustand/react/shallow';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="rf-md">
      <Markdown remarkPlugins={[remarkGfm]}>{content}</Markdown>
    </div>
  );
}

/** Small caps section heading — used to group config / output / errors */
function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 10,
        fontWeight: 600,
        color: 'var(--rf-text-dim)',
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        marginBottom: 8,
      }}
    >
      {children}
    </div>
  );
}

/** Generic section wrapper with consistent spacing */
function Section({ children, mb = 20 }: { children: React.ReactNode; mb?: number }) {
  return <div style={{ marginBottom: mb }}>{children}</div>;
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

/**
 * Model picker for LLM-backed function nodes. This is the single place a
 * node's model is chosen (idea-gen uses its own per-slot picker; data/tool
 * and non-LLM function nodes like library-save don't render it).
 */
function ModelSelector({
  node,
  onUpdateConfig,
}: {
  node: WorkflowNode;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
}) {
  const llmConfigs = useLlmConfigs();
  const selectedId = (node.config._llmConfigId as string | undefined) || '';

  return (
    <Section>
      <SectionHeading>模型</SectionHeading>
      {llmConfigs.length === 0 ? (
        <div
          style={{
            fontSize: 12,
            color: 'var(--rf-warning)',
            lineHeight: 1.55,
            padding: '8px 10px',
            borderRadius: 6,
            backgroundColor: 'var(--rf-warning-bg)',
            border: '1px solid rgba(245, 158, 11, 0.25)',
          }}
        >
          请先在右下角「设置 ⚙」中添加并填好 API Key 的模型配置
        </div>
      ) : (
        <select
          value={selectedId}
          onChange={(e) =>
            onUpdateConfig(node.id, { ...node.config, _llmConfigId: e.target.value || undefined })
          }
          style={{
            width: '100%',
            padding: '7px 10px',
            borderRadius: 6,
            backgroundColor: 'var(--rf-surface)',
            border: `1px solid ${selectedId ? 'var(--rf-border)' : 'rgba(245, 158, 11, 0.4)'}`,
            color: selectedId ? 'var(--rf-text)' : 'var(--rf-text-dim)',
            fontSize: 12,
            fontFamily: 'inherit',
            outline: 'none',
            boxSizing: 'border-box',
            cursor: 'pointer',
          }}
        >
          <option value="">选择模型…</option>
          {llmConfigs.map((c) => {
            const label = c.provider === 'anthropic' ? 'Claude' : c.provider;
            return (
              <option key={c.id} value={c.id}>
                {label} · {c.model}
              </option>
            );
          })}
        </select>
      )}
    </Section>
  );
}

// Function nodes that don't call an LLM and therefore need no model picker.
const NON_LLM_FUNCTION_TYPES = new Set(['library-save']);

interface NodeDetailProps {
  node: WorkflowNode;
  onClose: () => void;
  onExecute: (nodeId: string) => void;
  onCancel: (nodeId: string) => void;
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
  // Ask is a free-form text answer (not JSON), so render the raw output as
  // markdown directly. Running it through parseLLMOutput is harmful — any
  // stray `{` or `[` in the markdown (e.g. `[1]` citation, `{x}` placeholder,
  // code blocks) makes it greedily JSON.parse into a non-string object,
  // which then gets JSON.stringify'd back into a code-looking string.
  if (moduleType === 'ask') {
    let answerText: string;
    if (typeof outputData === 'string') {
      // Some LLMs (or earlier persistence layers) may have wrapped the answer
      // as a JSON string: `"...markdown..."`. Unwrap exactly one level if so.
      const trimmed = outputData.trim();
      if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
        try {
          const unwrapped = JSON.parse(trimmed);
          answerText = typeof unwrapped === 'string' ? unwrapped : outputData;
        } catch {
          answerText = outputData;
        }
      } else {
        answerText = outputData;
      }
    } else if (outputData && typeof outputData === 'object') {
      // Defensive: if server returned `{answer: "..."}` style wrapper, lift it.
      const obj = outputData as Record<string, unknown>;
      const candidate = obj.answer ?? obj.content ?? obj.text ?? obj.result;
      answerText = typeof candidate === 'string' ? candidate : JSON.stringify(outputData, null, 2);
    } else {
      answerText = String(outputData ?? '');
    }
    return (
      <div>
        <SectionHeading>回答结果</SectionHeading>
        <div
          style={{
            padding: '12px 14px',
            backgroundColor: 'var(--rf-surface)',
            border: '1px solid var(--rf-border)',
            borderRadius: 8,
          }}
        >
          <MarkdownContent content={answerText} />
        </div>
      </div>
    );
  }

  const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
  const parsed = parseLLMOutput(raw);

  if (!parsed) {
    return <DataPreview label="输出数据" data={outputData} color="#16a34a" />;
  }

  const renderMap: Record<string, React.ReactNode> = {
    analyze: <AnalyzeResult data={parsed as AnalyzeOutput} />,
    summarize: <SummarizeResult data={parsed as SummarizeOutput} />,
    'idea-gen': <IdeaGenResult data={parsed as IdeaItem[]} />,
    evaluate: <EvaluateResult data={parsed as EvaluateItem[]} />,
    decide: <DecideResult data={parsed as DecideOutput} />,
    critic: <CriticResult data={parsed as CriticOutput} />,
  };

  return (
    <div>
      <SectionHeading>分析结果</SectionHeading>
      {renderMap[moduleType] || <DataPreview label="输出数据" data={outputData} color="#16a34a" />}
    </div>
  );
}

export function NodeDetail({ node, onClose, onExecute, onCancel, onUpdateConfig, updateNodeProps }: NodeDetailProps) {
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
  // Tool-style data nodes (arxiv-search, web-fetch) are produced from config,
  // not from file uploads — they share the "run" affordance of function nodes.
  const isToolDataNode =
    node.type === 'arxiv-search' ||
    node.type === 'web-fetch' ||
    node.type === 'library-search';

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
          width: isFunctionModule ? 'var(--rf-panel-w-func)' : 'var(--rf-panel-w-data)',
          height: '100vh',
          boxSizing: 'border-box',
          backgroundColor: 'var(--rf-bg)',
          borderLeft: '1px solid var(--rf-border)',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
        fontFamily: 'var(--rf-font-sans)',
        color: 'var(--rf-text)',
        boxShadow: 'var(--rf-shadow-lg)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '14px 18px',
          flexShrink: 0,
          borderBottom: '1px solid var(--rf-border)',
        }}
      >
        {/* Module accent dot */}
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: mod?.color ?? 'var(--rf-info)',
            flexShrink: 0,
          }}
        />
        <span style={{ fontSize: 15, lineHeight: 1, flexShrink: 0 }}>{mod?.icon ?? '📦'}</span>
        <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--rf-text)' }}>
          {mod?.label ?? node.type}
        </span>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            padding: '3px 9px',
            borderRadius: 999,
            backgroundColor: statusCfg.bg,
            color: statusCfg.color,
            fontWeight: 500,
          }}
        >
          <span className={statusCfg.dotClass} />
          {statusCfg.label}
        </span>
        <button
          onClick={onClose}
          aria-label="关闭"
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--rf-text-muted)',
            width: 26,
            height: 26,
            borderRadius: 6,
            cursor: 'pointer',
            fontSize: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'inherit',
            transition: 'background-color var(--rf-duration) var(--rf-ease)',
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--rf-surface)'; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; }}
        >
          ×
        </button>
      </div>

      <ScrollableContainer contentStyle={panelContentStyle()}>
        {mod?.description && !isFunctionModule && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--rf-text-muted)',
              lineHeight: 1.55,
              marginBottom: 18,
            }}
          >
            {mod.description}
          </div>
        )}

        {isFunctionModule && node.type !== 'idea-gen' && !NON_LLM_FUNCTION_TYPES.has(node.type) && (
          <ModelSelector node={node} onUpdateConfig={onUpdateConfig} />
        )}

        {node.type === 'idea-gen' && (
          <IdeaGenConfigPanel
            node={node}
            onUpdateConfig={onUpdateConfig}
          />
        )}

        {mod?.configurable && mod.configurable.length > 0 && node.type !== 'idea-gen' && (
          <Section>
            <SectionHeading>配置</SectionHeading>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {mod.configurable.map((opt) => {
                const currentValue = node.config[opt.field] ?? opt.default ?? '';
                return (
                  <div key={opt.field}>
                    <label
                      style={{
                        display: 'block',
                        fontSize: 11,
                        color: 'var(--rf-text-muted)',
                        marginBottom: 4,
                        fontWeight: 500,
                      }}
                    >
                      {opt.label}
                    </label>
                    {opt.type === 'select' ? (
                      <select
                        value={String(currentValue)}
                        onChange={(e) => handleConfigChange(opt.field, e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: 6,
                          backgroundColor: 'var(--rf-surface)',
                          border: '1px solid var(--rf-border)',
                          color: 'var(--rf-text)',
                          fontSize: 12,
                          fontFamily: 'inherit',
                          outline: 'none',
                          boxSizing: 'border-box',
                          cursor: 'pointer',
                        }}
                      >
                        {(opt.options ?? []).map((o) => (
                          <option key={String(o.value)} value={String(o.value)}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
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
                          padding: '7px 10px',
                          borderRadius: 6,
                          backgroundColor: 'var(--rf-surface)',
                          border: '1px solid var(--rf-border)',
                          color: 'var(--rf-text)',
                          fontSize: 12,
                          fontFamily: 'inherit',
                          outline: 'none',
                          boxSizing: 'border-box',
                          transition: 'border-color var(--rf-duration) var(--rf-ease)',
                        }}
                        onFocus={(e) => { (e.currentTarget as HTMLElement).style.borderColor = mod?.color ?? 'var(--rf-info)'; }}
                        onBlur={(e) => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--rf-border)'; }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {node.errorMessage && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              backgroundColor: 'var(--rf-error-bg)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: 'var(--rf-error)',
              fontSize: 12,
              lineHeight: 1.55,
              marginBottom: 18,
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 4 }}>执行失败</div>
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
            <Section>
              <SectionHeading>PDF 预览</SectionHeading>
              <div style={{ borderRadius: 8, border: '1px solid var(--rf-border)', overflow: 'hidden', backgroundColor: 'var(--rf-surface)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--rf-border)' }}>
                  <span style={{ fontSize: 14 }}>📄</span>
                  <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--rf-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {pdfFileName}
                  </span>
                  <button
                    onClick={() => window.open(pdfUrl, '_blank')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--rf-border)',
                      backgroundColor: 'var(--rf-bg)',
                      color: 'var(--rf-text-muted)',
                      fontSize: 11,
                      fontWeight: 500,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    新窗口打开 ↗
                  </button>
                </div>
                <iframe
                  src={pdfUrl}
                  style={{ width: '100%', height: 420, border: 'none', display: 'block', backgroundColor: 'var(--rf-bg)' }}
                />
                {pdfTextPreview && (
                  <div style={{ padding: '10px 12px', borderTop: '1px solid var(--rf-border)' }}>
                    <SectionHeading>文本预览</SectionHeading>
                    <div style={{ fontSize: 11, lineHeight: 1.55, color: 'var(--rf-text-muted)', wordBreak: 'break-word', maxHeight: 140, overflow: 'auto' }}>
                      {pdfTextPreview}
                    </div>
                  </div>
                )}
              </div>
            </Section>
          );
        })()}

        {!isFunctionModule && node.type !== 'pdf-input' && <DataPreview label="输入数据" data={node.inputData} />}

        {isFunctionModule && node.status === 'done' && node.outputData != null && (
          <StructuredOutput moduleType={node.type} outputData={node.outputData} />
        )}

        {isFunctionModule && (node.status === 'running' || node.status === 'queued') && (
          <Section>
            <SectionHeading>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="rf-dot rf-dot--running" />
                {node.status === 'queued' ? '排队中' : '实时输出'}
              </span>
            </SectionHeading>
            {node.outputData != null ? (
              <div
                style={{
                  maxHeight: 320,
                  overflow: 'auto',
                  padding: '12px 14px',
                  borderRadius: 8,
                  backgroundColor: 'var(--rf-surface)',
                  border: '1px solid var(--rf-border)',
                }}
              >
                {typeof node.outputData === 'string'
                  ? <MarkdownContent content={node.outputData} />
                  : <pre style={{ margin: 0, fontFamily: 'var(--rf-font-mono)', fontSize: 11 }}>{JSON.stringify(node.outputData, null, 2)}</pre>}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--rf-text-muted)' }}>
                等待模型响应…
              </div>
            )}
          </Section>
        )}

        {isFunctionModule && (!node.outputData || (node.status !== 'done' && node.status !== 'running' && node.status !== 'queued')) && !node.errorMessage && (
          <div
            style={{
              padding: '28px 16px',
              textAlign: 'center',
              color: 'var(--rf-text-dim)',
              fontSize: 12,
              border: '1px dashed var(--rf-border)',
              borderRadius: 8,
              backgroundColor: 'var(--rf-surface)',
            }}
          >
            点击下方「运行」按钮执行分析
          </div>
        )}
      </ScrollableContainer>

      <div
        style={{
          padding: '14px 18px',
          borderTop: '1px solid var(--rf-border)',
          flexShrink: 0,
        }}
      >
        {isDataModule && !isToolDataNode ? (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              width: '100%',
              padding: '10px 16px',
              borderRadius: 8,
              backgroundColor: isBusy ? 'var(--rf-surface)' : (mod?.color ?? 'var(--rf-info)'),
              color: isBusy ? 'var(--rf-text-muted)' : '#ffffff',
              border: isBusy ? '1px solid var(--rf-border)' : '1px solid transparent',
              fontSize: 13,
              fontWeight: 500,
              cursor: isBusy ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              transition: 'opacity var(--rf-duration) var(--rf-ease), transform var(--rf-duration) var(--rf-ease)',
            }}
            onMouseEnter={(e) => { if (!isBusy) (e.currentTarget as HTMLElement).style.opacity = '0.92'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; }}
          >
            {node.status === 'uploading' ? '上传中…' : '选择文件上传'}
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
                  const wid = useWorkflowStore.getState().workflowId;
                  if (wid) formData.append('workflowId', wid);
                  formData.append('nodeType', node.type);
                  const res = await fetch('/api/upload', { method: 'POST', body: formData });
                  if (!res.ok) {
                    const errBody = await res.json().catch(() => ({ error: 'Upload failed' }));
                    throw new Error(errBody.error || 'Upload failed');
                  }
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
            onClick={() => (isBusy ? onCancel(node.id) : onExecute(node.id))}
            style={{
              width: '100%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '10px 16px',
              borderRadius: 8,
              backgroundColor: isBusy ? 'var(--rf-error-bg)' : (mod?.color ?? 'var(--rf-info)'),
              color: isBusy ? 'var(--rf-error)' : '#ffffff',
              border: isBusy ? '1px solid rgba(239, 68, 68, 0.25)' : '1px solid transparent',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
              transition: 'opacity var(--rf-duration) var(--rf-ease)',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.92'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; }}
          >
            {isBusy ? (
              <>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                  <rect x="1" y="1" width="8" height="8" rx="1.5" />
                </svg>
                取消运行
              </>
            ) : (
              <>
                <svg width="11" height="11" viewBox="0 0 11 11" fill="currentColor" aria-hidden="true">
                  <path d="M2 1.5 L9 5.5 L2 9.5 Z" />
                </svg>
                运行
              </>
            )}
          </button>
        )}
      </div>
    </div>
    </>
  );
}
