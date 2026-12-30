import { useEffect, useRef, useState } from 'react';
import { Unlink, X } from 'lucide-react';
import { useEditor, type TLShapeId } from 'tldraw';
import { useWorkflowStore, type WorkflowConnection } from '@/store/workflow-store';
import { getModule } from '@researchflow/shared';
import { invalidateNodeAndDownstream } from './graph-state';
import { wirePath } from './wire';

function getPortScreenPos(editor: ReturnType<typeof useEditor>, nodeId: string, side: 'left' | 'right') {
  // Off-screen shapes are culled from the DOM, but still have page geometry.
  const bounds = editor.getShapePageBounds(nodeId as TLShapeId);
  return bounds && editor.pageToViewport({
    x: side === 'left' ? bounds.minX : bounds.maxX,
    y: bounds.center.y,
  });
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1) * 0.5;
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

function getLineColor(conn: WorkflowConnection, editor: ReturnType<typeof useEditor>): string {
  try {
    const sourceShape = editor.getShape(conn.sourceNodeId as unknown as TLShapeId);
    const moduleType = sourceShape
      ? (sourceShape.props as Record<string, unknown>).moduleType as string
      : '';
    const sourceMod = getModule(moduleType);
    return sourceMod.color;
  } catch {
    return '#64748b';
  }
}

export function ConnectionOverlay({ highlight }: { highlight: string[] }) {
  const editor = useEditor();
  const svgRef = useRef<SVGSVGElement>(null);
  const connections = useWorkflowStore((s) => s.connections);
  const connecting = useWorkflowStore((s) => s.connecting);
  const run = useWorkflowStore((s) => s.run);
  const [anchor, choose] = useState<{ id: string; x: number; y: number } | null>(null);
  const chosenId = anchor?.id;
  const active = run?.status === 'running' && run.activeId;
  const marked = new Set(active ? [active] : highlight);
  const chosen = connections.find((edge) => edge.id === chosenId);
  const cards = editor.getCurrentPageShapes().flatMap((shape) => {
    if (shape.type !== 'data-node' && shape.type !== 'function-node') return [];
    const box = editor.getShapePageBounds(shape);
    if (!box) return [];
    const start = editor.pageToViewport({ x: box.minX, y: box.minY });
    const end = editor.pageToViewport({ x: box.maxX, y: box.maxY });
    return [{ left: start.x, top: start.y, right: end.x, bottom: end.y }];
  });

  useEffect(() => {
    if (!chosenId) return;
    const dismiss = () => choose(null);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [chosenId]);

  const [revision, setRevision] = useState(0);
  const rafRef = useRef<number>(0);
  const dirtyRef = useRef(false);

  useEffect(() => {
    const handler = () => {
      if (!dirtyRef.current) {
        dirtyRef.current = true;
        rafRef.current = requestAnimationFrame(() => {
          dirtyRef.current = false;
          setRevision((r) => r + 1);
        });
      }
    };
    editor.on('change', handler);
    return () => {
      editor.off('change', handler);
      cancelAnimationFrame(rafRef.current);
    };
  }, [editor]);

  useEffect(() => {
    let raf = 0;
    let pendingPoint: { x: number; y: number } | null = null;
    const handler = (e: PointerEvent) => {
      if (useWorkflowStore.getState().connecting.active) {
        pendingPoint = { x: e.clientX, y: e.clientY };
        if (raf !== 0) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (pendingPoint) {
            useWorkflowStore
              .getState()
              .updateConnectingMouse(pendingPoint.x, pendingPoint.y);
            pendingPoint = null;
          }
        });
      }
    };
    window.addEventListener('pointermove', handler);
    return () => {
      window.removeEventListener('pointermove', handler);
      cancelAnimationFrame(raf);
    };
  }, []);

  void revision;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useWorkflowStore.getState().connecting.active) {
        useWorkflowStore.getState().cancelConnecting();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Ownership is visual only. These dashed lines never enter the executable graph.
  const generated = editor.getCurrentPageShapes().map((shape) => {
    if (shape.type !== 'data-node' && shape.type !== 'function-node') return null;
    let config;
    try { config = JSON.parse(shape.props.config || '{}'); } catch { return null; }
    if (typeof config?._parentId !== 'string') return null;
    if (config._planNodeId && connections.some((edge) => edge.targetNodeId === shape.id)) return null;
    const from = editor.getShapePageBounds(config._parentId as TLShapeId);
    const to = editor.getShapePageBounds(shape.id);
    if (!from || !to) return null;
    const idea = config._ideaIndex != null;
    const start = editor.pageToViewport(idea
      ? { x: from.center.x, y: from.maxY } : { x: from.maxX, y: from.center.y });
    const end = editor.pageToViewport(idea
      ? { x: to.center.x, y: to.minY } : { x: to.minX, y: to.center.y });
    const mid = (start.y + end.y) / 2;
    const path = idea
      ? `M${start.x},${start.y} C${start.x},${mid} ${end.x},${mid} ${end.x},${end.y}`
      : bezierPath(start.x, start.y, end.x, end.y);
    return (
      <path key={shape.id} d={path} stroke={idea ? '#d97706' : '#9333ea'} strokeWidth={1.5}
        strokeDasharray="5 5" opacity={0.75} fill="none" aria-label="生成关系" />
    );
  });

  const sourceShape = connecting.active
    ? editor.getShape(connecting.sourceNodeId as unknown as TLShapeId)
    : null;

  const sourcePos = connecting.active && sourceShape
    ? getPortScreenPos(editor, connecting.sourceNodeId, 'right')
    : null;

  return (
    <>
    {chosen && anchor && run?.status !== 'running' && (
      <div className="rf-wire" style={{ left: anchor.x, top: anchor.y }}
        onPointerDown={(e) => e.stopPropagation()}>
        <button className="rf-quiet" onClick={() => {
          invalidateNodeAndDownstream(editor, chosen.targetNodeId);
          useWorkflowStore.getState().removeConnection(chosen.id);
          choose(null);
        }}><Unlink size={13} />断开连线</button>
        <button className="rf-icon-btn" aria-label="保留连线" onClick={() => choose(null)}><X size={14} /></button>
      </div>
    )}
    <svg
      ref={svgRef}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 999,
      }}
    >
      {generated}
      {[...marked].map((id) => {
        const bounds = editor.getShapePageBounds(id as TLShapeId);
        if (!bounds) return null;
        const start = editor.pageToViewport({ x: bounds.minX, y: bounds.minY });
        const end = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY });
        return <rect key={id} x={start.x - 5} y={start.y - 5} width={end.x - start.x + 10}
          height={end.y - start.y + 10} rx={9} fill="none" stroke="#6a58d8" strokeWidth={2} />;
      })}
      {connections.map((conn) => {
        const src = getPortScreenPos(editor, conn.sourceNodeId, 'right');
        const tgt = getPortScreenPos(editor, conn.targetNodeId, 'left');
        if (!src || !tgt) return null;
        const target = editor.getShape(conn.targetNodeId as TLShapeId);
        const status = (target?.props as { status?: string })?.status;
        const color = status === 'error' ? '#e11d48' : getLineColor(conn, editor);
        const path = wirePath(src, tgt, cards, editor.getZoomLevel());
        return (
          <g key={conn.id}>
            <path
              d={path}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (run?.status === 'running') return;
                const box = svgRef.current!.getBoundingClientRect();
                choose({ id: conn.id, x: Math.max(65, Math.min(e.clientX - box.left, box.width - 65)), y: e.clientY - box.top });
              }}
            />
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={conn.id === chosenId || marked.has(conn.targetNodeId) ? 3 : 2}
              opacity={status === 'running' || conn.id === chosenId || marked.has(conn.targetNodeId) ? 1 : 0.7}
              style={{ pointerEvents: 'none' }}
            />
            <circle
              cx={tgt.x}
              cy={tgt.y}
              r={4}
              fill={color}
              opacity={0.7}
              style={{ pointerEvents: 'none' }}
            />
          </g>
        );
      })}

      {connecting.active && sourcePos && (
        <path
          d={bezierPath(sourcePos.x, sourcePos.y, connecting.mouseX, connecting.mouseY)}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={2}
          strokeDasharray="8 4"
          opacity={0.9}
        />
      )}
    </svg>
    </>
  );
}
