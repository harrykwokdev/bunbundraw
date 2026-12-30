import { readyModel } from '@researchflow/shared';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, CornerDownLeft, Paperclip, Settings2, Sparkles, X } from 'lucide-react';
import { useSettingsStore, type LLMConfig } from '@/store/settings-store';
import { canAskAbout, nodeTitle, type AgentRequest } from '@/lib/canvas-agent';
import { DEMO_MODE } from '@/lib/demo';
import type { WorkflowNode } from '@/store/workflow-store';
import { ModuleIcon } from './ModuleIcon';

const examples = [
  ['文献综述', '检索近两年有关检索增强生成的论文，归纳主流方法、评估指标和研究空白。'],
  ['对比研究', '对比稀疏检索与语义检索，从准确率、计算成本和适用场景提出实验建议。'],
  ['探索选题', '从文献库检索多智能体协作研究，提出三个有依据的课题并比较可行性。'],
];

export function useAgentModel(inherited: unknown, version?: unknown) {
  const settings = useSettingsStore((s) => s.settings);
  const [modelId, select] = useState('');
  const models = settings.configs.filter(readyModel).map(config =>
    config.id === inherited && typeof version === 'string' && version.trim()
      ? { ...config, model: version.trim() } : config);
  const selected = models.find(c => c.id === modelId) ?? models.find(c => c.id === inherited)
    ?? models.find(c => c.id === settings.activeId) ?? models[0];
  return { selected, select, models };
}

export function AgentModelPicker({ model, onSettings }: {
  model: { models: LLMConfig[]; selected?: LLMConfig; select: (id: string) => void };
  onSettings: () => void;
}) {
  return <>
    {model.selected && <div className="rf-model">
      <select aria-label="Agent 模型" value={model.selected.id} onChange={(e) => model.select(e.target.value)}>
        {model.models.map((cfg) => <option value={cfg.id} key={cfg.id}>{cfg.model} · {cfg.provider}</option>)}
      </select>
      <ChevronDown size={14} />
    </div>}
    <button className="rf-quiet" title="配置模型" aria-label="配置模型" onClick={onSettings}>
      <Settings2 size={15} />{!model.selected && '配置模型'}
    </button>
  </>;
}

export function AgentMaterialPicker({ nodes, ids, toggle, done, eligible = canAskAbout }: {
  nodes: WorkflowNode[]; ids: string[]; toggle: (id: string) => void; done: () => void;
  eligible?: (node: WorkflowNode) => boolean;
}) {
  return <div className="rf-picker">
    {nodes.map((node) => {
      const chosen = ids.includes(node.id);
      const ready = eligible(node);
      return <button key={node.id} disabled={!ready && !chosen} aria-pressed={chosen} onClick={() => toggle(node.id)}>
        <ModuleIcon type={node.type} /><span>{nodeTitle(node)}</span>
        {!ready ? '待运行' : chosen && <Check size={15} />}
      </button>;
    })}
    <button onClick={done}>完成选择</button>
  </div>;
}

interface ComposerProps {
  nodes: WorkflowNode[];
  initialSources: string[];
  welcome: boolean;
  onClose: () => void;
  onSubmit: (request: AgentRequest) => void;
  onExample?: () => void;
  onSettings: () => void;
}

export function AgentComposer({ nodes, initialSources, welcome, onClose, onSubmit, onSettings, onExample }: ComposerProps) {
  const [prompt, setPrompt] = useState('');
  const [ids, setIds] = useState(initialSources);
  const [pick, setPick] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const sources = ids.map((id) => nodes.find((n) => n.id === id)).filter((n) => !!n);
  const missing = sources.length !== ids.length || sources.some((n) => !canAskAbout(n));
  const model = useAgentModel(sources[0]?.config._llmConfigId);
  const { selected } = model;
  const asking = ids.length > 0;
  const example = onExample && welcome && !prompt.trim();
  const ok = !!((DEMO_MODE || selected) && prompt.trim() && !missing);
  const toggle = (id: string) => {
    setIds((current) => current.includes(id) ? current.filter((key) => key !== id) : [...current, id]);
  };
  const submit = () => {
    if (example) onExample();
    else if (ok) onSubmit({ prompt: prompt.trim(), modelId: selected?.id, sources });
  };

  useEffect(() => {
    if (!welcome) input.current?.focus();
  }, [welcome]);

  return (
    <section className={`rf-compose ${welcome ? 'rf-welcome' : 'rf-popover'}`}
      aria-label="画布 Agent" onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          if (pick) setPick(false); else onClose();
        }
      }}>
      {welcome && (
        <div className="rf-intro">
          <div className="rf-kicker"><Sparkles size={16} /> ResearchFlow</div>
          <h1>你想研究什么？</h1>
          <p>{DEMO_MODE ? '打开示例，点引用编号核对原文。也可以输入自己的问题，试着搭建画布。' :
            '先让 Agent 画出计划。你可以调整每一步，再决定何时运行。'}</p>
        </div>
      )}
      <div className="rf-prompt">
        <div className="rf-row">
          <strong className="rf-agent-title"><Sparkles size={16} />{asking ? '基于材料提问' : '规划研究'}</strong>
          {!welcome && <span className="rf-hint">{DEMO_MODE ? '仅创建节点' : asking ? '保留原节点，另建回答' : '仅生成计划'}</span>}
          <button className="rf-icon-btn" aria-label="收起 Agent" title="收起 Agent" onClick={onClose}><X size={16} /></button>
        </div>
        {asking && <div className="rf-chips">
          {ids.map((id, index) => {
            const source = nodes.find((node) => node.id === id);
            const label = source ? nodeTitle(source) : '材料已删除';
            return <button key={id} title={`移除 ${label}`} onClick={() => toggle(id)}>
              {source && <ModuleIcon type={source.type} size={13} />}
              <span>{index + 1}. {label}</span><X size={13} />
            </button>;
          })}
        </div>}
        <textarea ref={input} aria-label={asking ? '向 Agent 提问' : '研究目标'}
          rows={welcome ? 3 : 2} value={prompt}
          placeholder={asking ? '这些材料支持哪些结论？还有哪些证据缺口？' : '输入研究问题、范围和预期成果…'}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }} />
        {missing && <p role="alert">材料已变更或未就绪，请先运行或移除该材料。</p>}
        {pick && <AgentMaterialPicker nodes={nodes} ids={ids} toggle={toggle}
          done={() => { setPick(false); input.current?.focus(); }} />}
        <div className="rf-row rf-compose-controls">
          {!!nodes.length && <button className="rf-quiet" aria-expanded={pick} onClick={() => setPick(!pick)}>
            <Paperclip size={14} />材料{asking && ` · ${ids.length}`}
          </button>}
          <AgentModelPicker model={model} onSettings={onSettings} />
          <button type="button" className="rf-primary" disabled={!ok && !example} title="⌘ / Ctrl + Enter" onClick={submit}>
            {example ? '打开示例画布' : DEMO_MODE ? '添加到画布' : asking ? '提问' : '生成计划'}<ArrowUp size={15} />
          </button>
        </div>
      </div>
      {welcome && <div className="rf-examples">
        {examples.map(([label, value]) => <button key={label} onClick={() => {
          setPrompt(value); input.current?.focus();
        }}><CornerDownLeft size={13} />{label}</button>)}
      </div>}
    </section>
  );
}
