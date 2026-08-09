import { useEffect, useRef, useState } from 'react';
import { useEditor, type TLShapeId } from 'tldraw';
import { useWorkflowStore, type WorkflowConnection } from '@/store/workflow-store';
import { getModule } from '@researchflow/shared';
import { invalidateNodeAndDownstream } from './graph-state';

function getPortScreenPos(
  nodeId: string,
  side: 'left' | 'right',
): { x: number; y: number } | null {
  const el = document.querySelector(`[data-port="${nodeId}"][data-side="${side}"]`);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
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

export function ConnectionOverlay() {
  const editor = useEditor();
  const svgRef = useRef<SVGSVGElement>(null);
  const connections = useWorkflowStore((s) => s.connections);
  const connecting = useWorkflowStore((s) => s.connecting);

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

  const sourceShape = connecting.active
    ? editor.getShape(connecting.sourceNodeId as unknown as TLShapeId)
    : null;

  const sourcePos = connecting.active && sourceShape
    ? getPortScreenPos(connecting.sourceNodeId, 'right')
    : null;

  return (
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
      {connections.map((conn) => {
        const src = getPortScreenPos(conn.sourceNodeId, 'right');
        const tgt = getPortScreenPos(conn.targetNodeId, 'left');
        if (!src || !tgt) return null;
        const color = getLineColor(conn, editor);
        return (
          <g key={conn.id}>
            <path
              d={bezierPath(src.x, src.y, tgt.x, tgt.y)}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
              onClick={() => {
                invalidateNodeAndDownstream(editor, conn.targetNodeId);
                useWorkflowStore.getState().removeConnection(conn.id);
              }}
            />
            <path
              d={bezierPath(src.x, src.y, tgt.x, tgt.y)}
              fill="none"
              stroke={color}
              strokeWidth={2}
              opacity={0.7}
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
  );
}
