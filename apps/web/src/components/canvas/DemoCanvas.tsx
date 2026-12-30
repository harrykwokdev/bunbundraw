import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Maximize, Minus, Plus, Settings, Sparkles, Trash2 } from 'lucide-react';
import { getModule } from '@researchflow/shared';
import { canAskAbout, nodeTitle, positionForAgent, type AgentRequest } from '@/lib/canvas-agent';
import { demoGraph } from '@/lib/demo-graph';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { SettingsPanel } from '../settings/SettingsPanel';
import { NodeDetail } from '../panels/NodeDetail';
import { AgentComposer } from './AgentComposer';
import { Toolbar } from './Toolbar';
import { ModuleIcon } from './ModuleIcon';
import { dependentIds } from './graph-state';
import { wirePath } from './wire';
import { STATUS_CONFIG, hexToLightTint } from './shapes/shared';

const noop = () => {};
const edge = (sourceNodeId: string, targetNodeId: string) => ({
  id: crypto.randomUUID(), sourceNodeId, targetNodeId, sourcePort: 'out', targetPort: 'in',
});

function preview(n: WorkflowNode) {
  if (n.type === 'arxiv-search' && n.outputData) return String(n.outputData).split('## 1. ')[1]?.split('\n')[0];
  return String(n.outputData || (nodeTitle(n) !== getModule(n.type).label ? nodeTitle(n) : getModule(n.type).description));
}

// This standalone Pages view uses DOM cards and SVG edges. All changes live
// in this tab, with the same material selection and evidence UI as the app.
export function Canvas() {
  const [nodes, setNodes] = useState<WorkflowNode[]>([]);
  const [selected, select] = useState('');
  const [settings, setSettings] = useState(false);
  const [composer, compose] = useState<string[] | null>([]);
  const [highlight, setHighlight] = useState<string[]>([]);
  const connections = useWorkflowStore(s => s.connections);
  const setConnections = useWorkflowStore(s => s.setConnections);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const [camera, setCamera] = useState({ x: 0, y: 0, z: 1 });
  const active = nodes.find(n => n.id === selected);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const panel = active ? getModule(active.type).category === 'data' ? 'var(--rf-panel-w-data)' : 'var(--rf-panel-w-func)' : '0px';
  const inputs = connections.filter(e => e.targetNodeId === selected).map(e => byId.get(e.sourceNodeId)!).filter(Boolean);
  const askable = active && canAskAbout(active);
  const openAgent = () => compose(askable ? [active.id] : []);

  function fit(cards: WorkflowNode[]) {
    if (!cards.length || !root.current) return;
    const { clientWidth: w, clientHeight: h } = root.current;
    const gutter = w > 950 ? 180 : 72;
    const l = Math.min(...cards.map(n => n.x)), r = Math.max(...cards.map(n => n.x + n.w));
    const t = Math.min(...cards.map(n => n.y)), b = Math.max(...cards.map(n => n.y + n.h));
    const z = Math.max(.15, Math.min(1, (w - gutter - 32) / (r - l), (h - 144) / (b - t)));
    setCamera({ x: (w + gutter - (l + r) * z) / 2, y: (h - (t + b) * z) / 2, z });
  }

  const latest = useRef(nodes);
  useLayoutEffect(() => { latest.current = nodes; }, [nodes]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width);
      fit(latest.current);
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { fit(latest.current); }, [selected, nodes.length]);

  function zoom(factor: number) {
    const { clientWidth, clientHeight } = root.current!;
    const z = Math.max(.15, Math.min(2, camera.z * factor));
    const scale = z / camera.z;
    setCamera({ z, x: camera.x * scale + clientWidth * (1 - scale) / 2, y: camera.y * scale + clientHeight * (1 - scale) / 2 });
  }

  function update(id: string, fields: Partial<WorkflowNode>, invalidate = false) {
    const affected = invalidate ? dependentIds(id, connections) : new Set<string>();
    setNodes(all => all.map(n => ({
      ...n, ...(affected.has(n.id) && n.status === 'done' ? { status: 'stale' as const } : {}),
      ...(n.id === id ? fields : {}),
    })));
  }

  function add(type: string, request?: AgentRequest, at?: { x: number; y: number }) {
    const sources = request?.sources ?? [];
    const pos = at ?? positionForAgent(nodes, sources, { x: 0, y: 0 });
    const id = crypto.randomUUID();
    const config = request ? { [type === 'ask' ? 'question' : 'goal']: request.prompt } : {};
    setNodes([...nodes, { id, type, config, ...pos, w: 232, h: 148, inputData: '', outputData: '', status: 'idle' }]);
    if (sources.length) setConnections([...connections, ...sources.map(s => edge(s.id, id))]);
    select(id);
    compose(null);
  }

  function editInputs(ids: string[]) {
    if (ids.length === inputs.length && ids.every((id, i) => inputs[i].id === id)) return;
    setConnections([...connections.filter(c => c.targetNodeId !== selected), ...ids.map(id => edge(id, selected))]);
    update(selected, {}, true);
  }

  function remove() {
    update(selected, {}, true);
    setNodes(all => all.filter(n => n.id !== selected));
    setConnections(connections.filter(e => e.sourceNodeId !== selected && e.targetNodeId !== selected));
    select('');
    compose(nodes.length === 1 ? [] : null);
  }

  const drag = useRef<{ x: number; y: number; startX: number; startY: number; node?: WorkflowNode; moved: boolean } | null>(null);
  function start(e: PointerEvent, node?: WorkflowNode) {
    if (e.button || !e.isPrimary) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, startX: node?.x ?? camera.x, startY: node?.y ?? camera.y, node, moved: false };
  }
  const boxes = nodes.map(n => ({ left: n.x, top: n.y, right: n.x + n.w, bottom: n.y + n.h }));
  return <>
    <div className="rf-workspace rf-board" ref={root} style={{ '--panel': panel } as React.CSSProperties}
      onDragOver={e => { if (e.dataTransfer.types.includes('application/researchflow-module')) e.preventDefault(); }}
      onDrop={e => {
        e.preventDefault();
        const data = e.dataTransfer.getData('application/researchflow-module');
        if (!data) return;
        try {
          const { moduleType } = JSON.parse(data);
          getModule(moduleType);
          add(moduleType, undefined, { x: (e.clientX - camera.x) / camera.z - 116, y: (e.clientY - camera.y) / camera.z - 74 });
        } catch { /* Ignore invalid external drops. */ }
      }}>
      <div className="rf-board-surface" onPointerDown={e => start(e)}
        onPointerCancel={() => { drag.current = null; }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || !e.isPrimary) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          d.moved = true;
          if (d.node) update(d.node.id, { x: d.startX + dx / camera.z, y: d.startY + dy / camera.z });
          else setCamera({ ...camera, x: d.startX + dx, y: d.startY + dy });
        }}
        onPointerUp={e => {
          if (!e.isPrimary) return;
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) { select(d.node?.id ?? ''); if (nodes.length) compose(null); }
        }}>
        <div className="rf-board-world" style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.z + ')' }}>
          <svg width="1" height="1" aria-hidden style={{ overflow: 'visible', position: 'absolute' }}>
            {connections.map(e => {
              const from = byId.get(e.sourceNodeId), to = byId.get(e.targetNodeId);
              if (!from || !to) return null;
              return <path key={e.id} fill="none" stroke={getModule(from.type).color} opacity=".65" strokeWidth={2}
                d={wirePath({ x: from.x + from.w, y: from.y + from.h / 2 }, { x: to.x, y: to.y + to.h / 2 }, boxes, 1)} />;
            })}
          </svg>
          {nodes.map(n => {
            const mod = getModule(n.type);
            return <button type="button" key={n.id} className="rf-board-node" aria-pressed={selected === n.id}
              style={{ left: n.x, top: n.y, width: n.w, height: n.h, borderLeftColor: mod.color }}
              data-highlight={highlight.includes(n.id)} onPointerDown={e => start(e, n)}
              onClick={e => { if (e.detail === 0) select(n.id); }}>
              <span style={{ background: hexToLightTint(mod.color) }}><ModuleIcon type={n.type} />
                <b>{String(n.config._label || mod.label)}</b>
                <small style={{ color: STATUS_CONFIG[n.status].color }}>{STATUS_CONFIG[n.status].label}</small>
              </span>
              <span>{preview(n)}</span>
              {n.config.query ? <small>{String(n.config.query)}</small> : null}
            </button>;
          })}
        </div>
      </div>
      <div className="rf-board-brand"><Sparkles size={16}/>ResearchFlow</div>
      <Toolbar narrow={width <= 950} onAddNode={type => add(type)} />
      <div className="rf-actions">
        {active && composer === null && <button className="rf-icon-btn" aria-label="删除节点" title="删除节点" onClick={remove}><Trash2 size={15}/></button>}
        <button className="rf-icon-btn" aria-label="打开设置" onClick={() => setSettings(true)}><Settings size={16}/></button>
        {composer === null && <button className="rf-agent-btn" onClick={openAgent}><Sparkles size={15}/>{askable ? '问 Agent' : 'Agent'}</button>}
      </div>
      {!!nodes.length && <div className="rf-board-zoom">
        <button aria-label="缩小" onClick={() => zoom(.8)}><Minus size={14}/></button>
        <button aria-label="缩放到全部节点" onClick={() => fit(nodes)}><Maximize size={14}/>{Math.round(camera.z * 100)}%</button>
        <button aria-label="放大" onClick={() => zoom(1.25)}><Plus size={14}/></button>
      </div>}
      {composer && <AgentComposer key={composer.join(',')} nodes={nodes} welcome={!nodes.length} initialSources={composer}
        onClose={() => compose(null)} onSettings={() => setSettings(true)}
        onSubmit={request => add(request.sources.length ? 'ask' : 'planner', request)}
        onExample={() => {
          const example = demoGraph();
          setNodes(example.nodes);
          setConnections(example.connections);
          select(example.answerId);
          compose(null);
        }} />}
    </div>
    {active && <NodeDetail key={active.id} node={active} nodes={nodes} inputs={inputs}
      onAsk={openAgent} onSettings={() => setSettings(true)} overlayOpen={settings || !!composer}
      onEditInputs={editInputs} onEditSource={inputData => update(selected, { inputData, status: 'idle', outputData: '' }, true)}
      onScope={isolated => update(selected, { config: { ...active.config, _isolated: isolated } })}
      onFit={ids => fit(nodes.filter(n => ids.includes(n.id)))} onHighlight={setHighlight} onFocusNode={select}
      onClose={() => select('')} onUpdateConfig={(id, config) => update(id, { config }, true)}
      updateNodeProps={update} onContinue={noop} onExecute={noop} onCancel={noop} />}
    <SettingsPanel open={settings} setOpen={setSettings} />
  </>;
}
