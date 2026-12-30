import { useState } from 'react';
import { ArrowUpRight, Check, SlidersHorizontal } from 'lucide-react';
import { canConnect, getModule } from '@researchflow/shared';
import { nodeTitle } from '@/lib/canvas-agent';
import { dependentIds } from '../canvas/graph-state';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { ModuleIcon } from '../canvas/ModuleIcon';
import { STATUS_CONFIG } from '../canvas/shapes/shared';

interface MaterialsProps {
  node: WorkflowNode;
  nodes: WorkflowNode[];
  inputs: WorkflowNode[];
  disabled: boolean;
  onFocusNode: (id: string) => void;
  onEditInputs: (ids: string[]) => void;
}

export function Materials({ node, nodes, inputs, disabled, onFocusNode, onEditInputs }: MaterialsProps) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const connections = useWorkflowStore((state) => state.connections);
  const excluded = draft ? dependentIds(node.id, connections) : null;
  const candidates = draft ? nodes.filter((n) => {
    const out = getModule(n.type).outputType;
    return !excluded?.has(n.id) && out && canConnect(out, node.type);
  }) : [];
  return (
    <section className="rf-materials">
      <div className="rf-row">
        <strong>输入材料 · {inputs.length}</strong>
        <button className="rf-quiet" disabled={disabled} aria-expanded={!!draft}
          onClick={() => setDraft(draft ? null : inputs.map((n) => n.id))}>
          <SlidersHorizontal size={13} />调整材料
        </button>
      </div>
      {draft ? <>
        <div className="rf-picker">
          {candidates.map((n) => {
            const active = draft.includes(n.id);
            return <button key={n.id} disabled={disabled} aria-pressed={active}
              onClick={() => setDraft(active ? draft.filter((id) => id !== n.id) : [...draft, n.id])}>
              <ModuleIcon type={n.type} /><span>{nodeTitle(n)}</span>{active && <Check size={15} />}
            </button>;
          })}
          {!candidates.length && <p>先在画布上添加材料。</p>}
        </div>
        <div className="rf-row">
          <button className="rf-quiet" onClick={() => setDraft(null)}>取消</button>
          <button className="rf-secondary" disabled={disabled} onClick={() => {
            onEditInputs(draft); setDraft(null);
          }}>应用连线 · {draft.length}</button>
        </div>
      </> : <>
        {inputs.map((source, index) => {
          const cfg = STATUS_CONFIG[source.status] ?? STATUS_CONFIG.idle;
          return <button key={source.id} className="rf-source" title={nodeTitle(source)} onClick={() => onFocusNode(source.id)}>
            <span>{index + 1}</span><ModuleIcon type={source.type} size={14} />
            <span className="rf-source-name">{nodeTitle(source)}</span>
            <span className={cfg.dotClass} />{cfg.label}<ArrowUpRight size={13} />
          </button>;
        })}
        {!inputs.length && <div className="rf-caption">从画布上选择材料，或连接上游节点。</div>}
      </>}
    </section>
  );
}
