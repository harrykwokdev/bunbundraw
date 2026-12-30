import { useState } from 'react';
import { ArrowUpRight, Maximize, Play, RefreshCw, Sparkles, Square } from 'lucide-react';
import { executionGraph, getModule, isPlanStep, type RunScope } from '@researchflow/shared';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { useSettingsStore } from '@/store/settings-store';
import { nodeTitle } from '@/lib/canvas-agent';
import { DEMO_MODE } from '@/lib/demo';
import { ModuleIcon } from '../canvas/ModuleIcon';
import { STATUS_CONFIG } from '../canvas/shapes/shared';

interface RunProps {
  node: WorkflowNode;
  nodes: WorkflowNode[];
  onFocusNode: (id: string) => void;
  onFit: (ids: string[]) => void;
  onHighlight: (ids: string[]) => void;
  onScope: (isolated: boolean) => void;
  onExecute: (id: string, scope: RunScope) => void;
  onCancel: (id: string) => void;
}

export function PlanReview({ node, nodes, onFocusNode, onFit, onHighlight }: Omit<RunProps, 'onExecute' | 'onCancel' | 'onScope'>) {
  const connections = useWorkflowStore((state) => state.connections);
  const models = useSettingsStore((state) => state.settings.configs);
  const steps = nodes.filter((n) => isPlanStep(n, node.id));
  if (!steps.length) return null;
  const graph = executionGraph(node.id, connections, 'plan', nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <section className="rf-plan" aria-label="计划步骤">
      <div className="rf-row">
        <strong>{String(node.config._planTitle || '研究计划')}</strong>
        <button className="rf-quiet" onClick={() => onFit([node.id, ...steps.map((step) => step.id)])}>
          <Maximize size={13} />查看计划
        </button>
      </div>
      {typeof node.config._rationale === 'string' && <p>{node.config._rationale}</p>}
      <div className="rf-caption">{steps.length} 个步骤 · 选择步骤查看材料、调整参数</div>
      {graph.order.filter((id) => graph.targets.has(id)).map((id, i) => {
        const step = byId.get(id)!;
        const cfg = step.config;
        const mod = getModule(step.type);
        const status = STATUS_CONFIG[step.status] ?? STATUS_CONFIG.idle;
        const model = models.find((c) => c.id === cfg._llmConfigId);
        const inputs = graph.upstream.get(id)?.map((up) => byId.get(up)).filter((n) => !!n) ?? [];
        const detail = cfg._purpose || cfg.query || cfg.url || cfg.question ||
          (inputs.length ? '来自 ' + inputs.map(nodeTitle).join('、') : mod.description);
        const modelLabel = Array.isArray(cfg.ideaSlots) && cfg.ideaSlots.length ? `${cfg.ideaSlots.length} 个方向`
          : step.status === 'done' && cfg._model ? '已用 ' + cfg._model + (model ? '' : ' · 重跑需选模型')
          : String(cfg._modelVersion || model?.model || '待选模型');
        return (
          <button key={id} className="rf-step" onClick={() => onFocusNode(id)}
            onPointerEnter={() => onHighlight([id])} onPointerLeave={() => onHighlight([])}
            onFocus={() => onHighlight([id])} onBlur={() => onHighlight([])}>
            <span className="rf-step-number">{String(i + 1).padStart(2, '0')}</span>
            <span className="rf-step-main">
              <span className="rf-row">
                <ModuleIcon type={step.type} size={15} />
                <b>{String(cfg._label || mod.label)}</b>
                <span className={status.dotClass} />{status.label}
              </span>
              <span className="rf-step-note" title={String(detail)}>{String(detail)}</span>
              {mod.requiresLLM && <span className="rf-model-note">{modelLabel}</span>}
            </span>
            <ArrowUpRight size={14} />
          </button>
        );
      })}
    </section>
  );
}

export function RunControls({ node, nodes, onExecute, onCancel, onFocusNode, onFit, onScope }: RunProps) {
  const connections = useWorkflowStore((s) => s.connections);
  const run = useWorkflowStore((s) => s.run);
  const isolated = node.config._isolated === true;
  const [confirming, setConfirming] = useState(false);
  const planning = node.type === 'planner';
  const existing = planning && nodes.some((child) => isPlanStep(child, node.id));
  const changed = existing && node.config._planGoal && node.config._planGoal !== String(node.config.goal ?? '').trim();
  const branch = executionGraph(node.id, connections, 'branch', nodes);
  const scope = planning ? (existing ? 'plan' : 'node') : isolated ? 'node' : 'branch';
  const graph = executionGraph(node.id, connections, scope, nodes);
  const steps = graph.order.map((id) => nodes.find((n) => n.id === id)).filter((n) => !!n);
  const issued = steps.filter((n) => !graph.reused.has(n.id) && !graph.missing.has(n.id));
  const modelCount = issued.filter((n) => getModule(n.type).requiresLLM).length;
  const writes = issued.some((n) => n.type === 'library-save');
  const missing = steps.find((n) => graph.missing.has(n.id));
  const disconnected = issued.find((n) => getModule(n.type).inputs.length && !graph.upstream.get(n.id)?.length);
  if (run?.status === 'running') {
    return <div className="rf-row rf-live">
      <span><i className="rf-dot rf-dot--running" /> {run.activeLabel || '正在准备运行'} · {run.completed}/{run.total}</span>
      <button className="rf-secondary" onClick={() => onCancel(node.id)}><Square size={13} />取消运行</button>
    </div>;
  }
  if (confirming && existing) {
    return <div className="rf-control">
      <p className="rf-caution">新计划生成成功后会替换现有步骤、连线和运行结果。计划外的节点会保留。</p>
      <div className="rf-row">
        <button className="rf-secondary" onClick={() => setConfirming(false)}>保留当前计划</button>
        <button className="rf-primary" onClick={() => { setConfirming(false); onExecute(node.id, 'node'); }}>确认重新规划</button>
      </div>
    </div>;
  }
  return (
    <div className="rf-control">
      {!planning && branch.order.length > 1 && (
        <div className="rf-tabs" role="group" aria-label="执行范围">
          <button aria-pressed={isolated} onClick={() => onScope(true)}>仅此步</button>
          <button aria-pressed={!isolated} onClick={() => onScope(false)}>
            {branch.targets.size > 1 ? '连同上下游' : '包含上游'}
          </button>
        </div>
      )}
      {!!changed && <p className="rf-caution">研究目标已修改，当前计划仍基于先前目标。</p>}
      {(!planning || existing) && (
        <div className="rf-row rf-scope">
          <span>{scope === 'node' ? '仅运行此节点' : graph.order.length + ' 个节点'}{modelCount > 0 && ` · ${modelCount} 个模型节点`}
            {!!graph.reused.size && ` · 复用 ${graph.reused.size} 项`}{writes && <b> · 写入文献库</b>}</span>
          <button className="rf-quiet" title="在画布上查看本次范围"
            onClick={() => onFit(graph.order)}><Maximize size={13} />查看范围</button>
        </div>
      )}
      {missing && <button className="rf-caution" onClick={() => onFocusNode(missing.id)}>先运行「{nodeTitle(missing)}」以准备材料 ↗</button>}
      {!missing && disconnected && (disconnected.id === node.id
        ? <p className="rf-caution">请先在「输入与配置」中添加材料。</p>
        : <button className="rf-caution" onClick={() => onFocusNode(disconnected.id)}>为「{nodeTitle(disconnected)}」添加输入材料 ↗</button>)}
      {DEMO_MODE ? <p className="rf-caption">在线演示仅供编辑和查看，请在本地运行。</p> : <div className="rf-row">
        {existing && <button className="rf-secondary" onClick={() => setConfirming(true)}><RefreshCw size={14} />重新规划</button>}
        <button className="rf-primary" disabled={!!missing || !!disconnected || !!changed || (planning && !String(node.config.goal ?? '').trim())}
          onClick={() => onExecute(node.id, scope)}>
          {planning && !existing ? <Sparkles size={15} /> : <Play size={14} fill="currentColor" />}
          {planning ? (existing ? `运行计划 · ${graph.targets.size} 步` : '生成计划') : node.status === 'done' || node.status === 'stale' ? '重新运行' : '运行'}
        </button>
      </div>}
    </div>
  );
}
