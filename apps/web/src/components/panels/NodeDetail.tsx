import { presetFor, readyModel } from '@researchflow/shared';
import { lazy, Suspense, useEffect } from 'react';
import { getModule, isPlanStep, type ResearchRound, type RunScope } from '@researchflow/shared';
import { ResearchHistory } from './ResearchHistory';
import { ArrowLeft, ScanSearch, Settings2, Sparkles } from 'lucide-react';
import { canAskAbout } from '@/lib/canvas-agent';
import { DEMO_MODE } from '@/lib/demo';
import { ModuleIcon } from '../canvas/ModuleIcon';
import { Materials } from './Materials';
import { resolveSources } from '@/lib/evidence';
import { PlanReview, RunControls } from './RunControls';
import { panelContentStyle } from '@/components/canvas/shapes/shared';
import { ScrollableContainer } from '@/components/canvas/shapes/ScrollableContainer';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { STATUS_CONFIG } from '@/components/canvas/shapes/shared';
import { useSettingsStore } from '@/store/settings-store';
import { useShallow } from 'zustand/react/shallow';

const NodeOutput = lazy(() =>
  import('./NodeOutput').then((module) => ({ default: module.NodeOutput })),
);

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
      s.settings.configs.filter(readyModel)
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
  const existingSlots = Array.isArray(node.config.ideaSlots) && node.config.ideaSlots.length > 0
    ? node.config.ideaSlots as IdeaSlotData[] : null;
  // Opening a generated node must never mutate the graph or erase its result.
  if (!existingSlots) {
    return (
      <Section>
        <ModelSelector node={node} onUpdateConfig={onUpdateConfig} />
        <button className="rf-source" onClick={() => onUpdateConfig(node.id, {
          ...node.config,
          ideaSlots: ['基础理论', '应用研究', '跨学科创新'].map((style) => ({
            style, llmConfigId: node.config._llmConfigId,
          })),
        })}>
          为每个研究方向单独选择模型
        </button>
      </Section>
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
  const config = llmConfigs.find((c) => c.id === selectedId);
  const live = useSettingsStore((s) => s.availableModels[selectedId]);
  const override = typeof node.config._modelVersion === 'string' ? node.config._modelVersion : '';
  const choices = new Set(live?.length ? live : config && presetFor(config)?.models);
  if (config) choices.delete(config.model);
  if (override) choices.add(override);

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
          请在设置中添加可用模型。
        </div>
      ) : (
        <select
          aria-label="节点模型"
          value={selectedId}
          onChange={(e) =>
            onUpdateConfig(node.id, { ...node.config, _llmConfigId: e.target.value || undefined, _modelVersion: undefined })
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
      {config && !!choices.size && <div className="rf-version">
        <label>本节点模型版本
          <select value={override} onChange={(e) => onUpdateConfig(node.id,
            { ...node.config, _modelVersion: e.target.value || undefined })}>
            <option value="">跟随配置 · {config.model}</option>
            {Array.from(choices).map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <small>{live?.length ? '版本来自接口列表' : '版本来自官方示例'} · {node.type === 'planner' ? '新计划继承此选择' : '不改变其他节点'}</small>
      </div>}
    </Section>
  );
}

interface NodeDetailProps {
  nodes: WorkflowNode[];
  onAsk: () => void;
  onContinue: (round?: ResearchRound) => void;
  onSettings: () => void;
  onEditInputs: (ids: string[]) => void;
  onEditSource: (data: { text: string }) => void;
  onScope: (isolated: boolean) => void;
  overlayOpen: boolean;
  onFit: (ids: string[]) => void;
  onHighlight: (ids: string[]) => void;
  inputs: WorkflowNode[];
  onFocusNode: (id: string) => void;
  node: WorkflowNode;
  onClose: () => void;
  onExecute: (nodeId: string, scope: RunScope) => void;
  onCancel: (nodeId: string) => void;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
  updateNodeProps: (id: string, updates: Partial<WorkflowNode>) => void;
}

export function NodeDetail(props: NodeDetailProps) {
  const { node, inputs, onFocusNode, onClose, onUpdateConfig, updateNodeProps, nodes,
    onAsk, onSettings, onEditInputs, overlayOpen } = props;
  const parent = nodes.find((n) => n.id === node.config._parentId && n.type === 'planner');
  const previous = nodes.find(n => n.type === 'ask' && n.id === node.config._previousAnswerId);
  const evidence = resolveSources(node, inputs, previous);
  const versions = nodes.filter(n => n.type === 'ask' && n.config._previousAnswerId === node.id);
  const hasPlan = node.type === 'planner' && nodes.some((n) => isPlanStep(n, node.id));
  let mod;
  try {
    mod = getModule(node.type);
  } catch {
    mod = null;
  }

  const running = useWorkflowStore((s) => s.run?.status === 'running');
  const statusCfg = STATUS_CONFIG[node.status] ?? STATUS_CONFIG.idle;

  const isDataModule = mod?.category === 'data';
  const isFunctionModule = mod?.category === 'function';
  const isBusy = node.status === 'running' || node.status === 'uploading' || node.status === 'queued';
  // Tool-style data nodes (arxiv-search, web-fetch) are produced from config,
  // not from file uploads — they share the "run" affordance of function nodes.
  const isToolDataNode =
    node.type === 'arxiv-search' ||
    node.type === 'web-fetch' ||
    node.type === 'library-search';

  const reading = (node.status === 'done' || node.status === 'stale' || isBusy) && (isFunctionModule || isToolDataNode);
  const question = node.type === 'ask' && typeof node.config.question === 'string' ? node.config.question : '';
  const handleConfigChange = (field: string, value: unknown) => {
    onUpdateConfig(node.id, { ...node.config, [field]: value });
  };

  useEffect(() => {
    if (overlayOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, overlayOpen]);

  return (
    <>
      <div
        className="rf-detail"
        role="dialog"
        aria-modal="false"
        aria-label={`${mod?.label ?? node.type}节点详情`}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          width: `min(${isFunctionModule ? 'var(--rf-panel-w-func)' : 'var(--rf-panel-w-data)'}, 100vw)`,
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
        <ModuleIcon type={node.type} size={19} />
        <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--rf-text)' }}>
          {mod?.label ?? node.type}
        </span>
        {mod?.requiresLLM && <button className="rf-quiet" title="配置模型" onClick={onSettings}>
          <Settings2 size={14} />配置模型
        </button>}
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
        {!DEMO_MODE && node.type === 'ask' && !running && <ResearchHistory node={node} changed={evidence.changed}
          onFocus={onFocusNode} onResume={props.onContinue} />}
        {(previous || versions.length > 0 || node.config._reviewStatus === 'pending') && <nav className="rf-versions" aria-label="回答版本">
          {previous && <button className="rf-quiet" onClick={() => onFocusNode(previous.id)}>
            <ArrowLeft size={14} />返回原回答
          </button>}
          {node.config._reviewStatus === 'pending' && node.status === 'done' && <strong>新回答 · 待复核</strong>}
          {node.config._reviewStatus !== 'pending' && previous && node.status === 'done' && <span>新回答</span>}
          {versions.map((v, i) => <button className="rf-quiet" key={v.id} onClick={() => onFocusNode(v.id)}>
            查看新回答{versions.length > 1 && ' ' + (i + 1)}{v.status !== 'done' && ' · ' + (STATUS_CONFIG[v.status]?.label || '未完成')} →
          </button>)}
        </nav>}
        {parent && <button className="rf-quiet rf-back" onClick={() => onFocusNode(parent.id)}>
          <ArrowLeft size={14} />返回计划 · {String(parent.config._planTitle || '研究计划')}
        </button>}
        {typeof node.config._label === 'string' && <h2 className="rf-title">{node.config._label}</h2>}
        {typeof node.config._purpose === 'string' && <p className="rf-purpose">{node.config._purpose}</p>}
        {node.status === 'stale' && <p className="rf-caution">材料或配置已变化。以下为上次输出，请重新运行后再引用。</p>}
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

        {reading && question && <p className="rf-question">{question}</p>}
        {node.type === 'text-input' && <textarea aria-label="文本材料" placeholder="粘贴原文、约束或研究笔记…" disabled={running}
          className="rf-prompt-field" rows={12} onChange={(e) => props.onEditSource({ text: e.target.value })}
          value={typeof node.inputData === 'string' ? node.inputData : String((node.inputData as {text?: string})?.text ?? '')} />}
        <details className="rf-node-settings" open={!reading} hidden={isDataModule && !isToolDataNode}>
          <summary>{node.type === 'planner' ? '研究目标与模型' : isToolDataNode ? '检索参数' : '输入与配置'}
            {reading && <span>{[inputs.length ? inputs.length + ' 项材料' : '',
              typeof node.config._model === 'string' && node.status === 'done' ? node.config._model : ''].filter(Boolean).join(' · ')}</span>}
          </summary>
        {isFunctionModule && node.type !== 'planner' && (
          <Materials node={node} nodes={nodes} inputs={inputs} disabled={running}
            onFocusNode={onFocusNode} onEditInputs={onEditInputs} />
        )}
        <fieldset disabled={running} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
        {mod?.requiresLLM && node.type !== 'idea-gen' && (
          <ModelSelector node={node} onUpdateConfig={onUpdateConfig} />
        )}

        {node.type === 'idea-gen' && (
          <IdeaGenConfigPanel
            node={node}
            onUpdateConfig={onUpdateConfig}
          />
        )}

        {mod?.configurable && mod.configurable.length > 0 && (
          <Section>
            <SectionHeading>配置</SectionHeading>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {mod.configurable.map((opt) => {
                const currentValue = node.config[opt.field] ?? opt.default ?? '';
                return (
                  <div key={opt.field}>
                    <label htmlFor={'rf-opt-' + opt.field}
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
                        id={'rf-opt-' + opt.field}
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
                    ) : opt.field === 'goal' || opt.field === 'question' ? (
                      <textarea id={'rf-opt-' + opt.field} rows={2} className="rf-prompt-field"
                        value={String(currentValue)} onChange={(e) => handleConfigChange(opt.field, e.target.value)} />
                    ) : (
                      <input id={'rf-opt-' + opt.field}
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

        </fieldset>
        </details>
        {hasPlan && <PlanReview {...props} />}
        {node.type === 'planner' && (
          <div style={{ fontSize: 12, color: 'var(--rf-text-muted)', marginBottom: 16 }}>
            虚线表示生成关系，实线传递材料。重新规划会替换该计划的节点与连线。
          </div>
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

        {node.type === 'planner' && isBusy && <div className="rf-live"><i className="rf-dot rf-dot--running" /> 正在编排研究步骤…</div>}
        {node.type !== 'planner' && (isFunctionModule || isToolDataNode) &&
          (node.status === 'done' || node.status === 'stale' || node.status === 'running' || node.status === 'queued') &&
          (node.outputData != null || node.status !== 'done') && (
            <Suspense fallback={<div style={{ fontSize: 12, color: 'var(--rf-text-muted)' }}>加载输出…</div>}>
              <NodeOutput
                moduleType={node.type}
                outputData={node.outputData}
                sources={evidence}
                onFocusNode={onFocusNode}
                status={node.status === 'stale' ? 'done' : node.status}
              />
            </Suspense>
          )}

        {isFunctionModule && !hasPlan && !isBusy && node.status !== 'done' && node.status !== 'stale' && !node.errorMessage && (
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
            {DEMO_MODE ? '可在这里编辑节点。运行 Agent 请使用本地版。' :
              node.type === 'planner' ? '填写研究目标，生成可编辑的工作流' : inputs.length ? '确认执行范围后，点击下方「运行」' : '请先添加输入材料'}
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
        {!running && node.type !== 'planner' && canAskAbout(node) && <div className="rf-row">
          <button className="rf-follow" onClick={onAsk}>
            <Sparkles size={15} />{node.type === 'ask' ? '基于回答继续追问' : '基于此节点提问'}
          </button>
          {!DEMO_MODE && node.type === 'ask' && !evidence.changed && <button className="rf-follow" onClick={() => props.onContinue()}
            title="只读检查现有依据，预览如何补充研究"><ScanSearch size={15} />继续研究</button>}
        </div>}
        {DEMO_MODE && node.type === 'pdf-input' ? <p className="rf-caption">上传论文请使用本地版。</p> : node.type === 'pdf-input' ? (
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
              accept=".pdf,application/pdf"
              style={{ display: 'none' }}
              disabled={isBusy || running}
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
                  onUpdateConfig(node.id, node.config);
                  updateNodeProps(node.id, {
                    inputData: { fileName: file.name, fileId: data.id, filePath: data.filePath, textPreview: data.textPreview },
                    status: 'done', outputData: '', errorMessage: '',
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
          <RunControls {...props} />
        )}
      </div>
    </div>
    </>
  );
}
