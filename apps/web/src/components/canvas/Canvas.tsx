import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tldraw, useEditor } from 'tldraw';
import 'tldraw/tldraw.css';
import { DataNodeShapeUtil } from './shapes/DataNodeShape';
import { FunctionNodeShapeUtil } from './shapes/FunctionNodeShape';
import { Toolbar } from './Toolbar';
import { CustomMainMenu } from './CustomMainMenu';
import { NodeDetail } from '../panels/NodeDetail';
import { ConnectionOverlay } from './ConnectionOverlay';
import { SettingsPanel } from '../settings/SettingsPanel';
import { useWorkflowStore } from '@/store/workflow-store';
import { useCanvasNodes } from './hooks/useCanvasNodes';
import { useNodeExecution } from './hooks/useNodeExecution';

const shapeUtils = [DataNodeShapeUtil, FunctionNodeShapeUtil];

const SAVE_DEBOUNCE_MS = 1000;

function CanvasInner() {
  const editor = useEditor();
  const { getNodes, getNode, updateNodeProps } = useCanvasNodes();
  const { runNode, cancelNode } = useNodeExecution({ editor, getNodes, getNode, updateNodeProps });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const prevLenRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connections = useWorkflowStore((s) => s.connections);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const pendingSnapshot = useWorkflowStore((s) => s.pendingSnapshot);
  const selectedNode = selectedNodeId ? getNode(selectedNodeId) : null;

  useEffect(() => {
    const handler = () => {
      const selectedIds = editor.getSelectedShapeIds();
      if (selectedIds.length === 1) {
        const shapeId = selectedIds[0];
        const shape = editor.getShape(shapeId);
        if (shape && (shape.type === 'data-node' || shape.type === 'function-node')) {
          const moduleType = (shape.props as Record<string, unknown>).moduleType as string;
          if (moduleType === 'text-input' || moduleType === 'image-input') {
            setSelectedNodeId(null);
          } else {
            setSelectedNodeId(shape.id);
          }
          prevLenRef.current = 1;
        } else {
          if (selectedIds.length !== prevLenRef.current) {
            setSelectedNodeId(null);
          }
        }
      } else {
        if (selectedIds.length !== prevLenRef.current) {
          setSelectedNodeId(null);
        }
      }
      prevLenRef.current = selectedIds.length;
    };

    editor.on('change', handler);
    return () => {
      editor.off('change', handler);
    };
  }, [editor]);

  useEffect(() => {
    if (!pendingSnapshot) return;

    try {
      const snap = pendingSnapshot as { store?: Record<string, unknown> };
      if (snap.store && typeof snap.store === 'object') {
        editor.store.loadStoreSnapshot(
          snap as Parameters<typeof editor.store.loadStoreSnapshot>[0]
        );
      }
    } finally {
      useWorkflowStore.getState().setPendingSnapshot(null);
    }
  }, [editor, pendingSnapshot]);

  useEffect(() => {
    if (!workflowId) return;

    const handler = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const snapshot = editor.store.getStoreSnapshot();
        fetch(`/api/workflows/${workflowId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ canvasState: snapshot }),
        }).catch((err) => { console.error('[API] Failed to save workflow canvas:', err); });
      }, SAVE_DEBOUNCE_MS);
    };

    editor.on('change', handler);
    return () => {
      editor.off('change', handler);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [editor, workflowId]);

  const prevConnIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!workflowId) return;

    const currentIds = new Set(connections.map((c) => c.id));
    const prevIds = prevConnIdsRef.current;

    const added = connections.filter((c) => !prevIds.has(c.id));
    const removed = [...prevIds].filter((id) => !currentIds.has(id));

    prevConnIdsRef.current = currentIds;

    for (const conn of added) {
      fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...conn, workflowId }),
      }).catch((err) => { console.error('[API] Failed to create connection:', err); });
    }

    for (const id of removed) {
      fetch('/api/connections', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      }).catch((err) => { console.error('[API] Failed to delete connection:', err); });
    }
  }, [connections, workflowId]);

  const handleClose = useCallback(() => {
    setSelectedNodeId(null);
    editor.selectNone();
  }, [editor]);

  const handleUpdateConfig = useCallback((nodeId: string, config: Record<string, unknown>) => {
    updateNodeProps(nodeId, { config });
  }, [updateNodeProps]);

  const [isDragging, setIsDragging] = useState(false);
  const [dragColor, setDragColor] = useState('#3b82f6');

  const handleAddNode = useCallback((moduleType: string, shapeType: string, screenX?: number, screenY?: number) => {
    let x: number, y: number;
    if (screenX !== undefined && screenY !== undefined) {
      const pagePoint = editor.screenToPage({ x: screenX, y: screenY });
      x = pagePoint.x - 100;
      y = pagePoint.y - 60;
    } else {
      const viewport = editor.getViewportPageBounds();
      x = viewport.x + viewport.width / 2 - 100;
      y = viewport.y + viewport.height / 2 - 60;
    }
    editor.createShape({
      type: shapeType as 'data-node' | 'function-node',
      x,
      y,
      props: { moduleType },
    });
  }, [editor]);

  useEffect(() => {
    const handler = (e: Event) => {
      const { moduleType, shapeType, screenX, screenY } = (e as CustomEvent).detail;
      handleAddNode(moduleType, shapeType, screenX, screenY);
    };
    window.addEventListener('researchflow-drop', handler);
    return () => window.removeEventListener('researchflow-drop', handler);
  }, [handleAddNode]);

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('application/researchflow-module')) {
        try {
          const raw = e.dataTransfer.getData('application/researchflow-module');
          if (raw) {
            const { color } = JSON.parse(raw);
            if (color) setDragColor(color);
          }
        } catch { /* invalid drag data */ }
        setIsDragging(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('application/researchflow-module')) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el || !el.closest('[data-researchflow-canvas]')) {
          setIsDragging(false);
        }
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('application/researchflow-module')) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onDrop = (e: DragEvent) => {
      setIsDragging(false);
      const raw = e.dataTransfer?.getData('application/researchflow-module');
      if (!raw) return;
      // Reject only if dropped back on the toolbar palette itself.
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-toolbar]')) return;
      // Consume the event in capture phase so tldraw's own drop handlers
      // (which try to inject the drop as an asset on the canvas) won't fire.
      e.preventDefault();
      e.stopPropagation();
      try {
        const { moduleType, shapeType } = JSON.parse(raw);
        window.dispatchEvent(new CustomEvent('researchflow-drop', {
          detail: { moduleType, shapeType, screenX: e.clientX, screenY: e.clientY },
        }));
      } catch { /* invalid drop payload */ }
    };
    const onDragEnd = () => {
      setIsDragging(false);
    };

    // Use capture phase so tldraw 5's own drop handlers (which handle native
    // image/PDF drops onto the canvas) don't swallow our events first.
    document.addEventListener('dragenter', onDragEnter, true);
    document.addEventListener('dragleave', onDragLeave, true);
    document.addEventListener('dragover', onDragOver, true);
    document.addEventListener('drop', onDrop, true);
    document.addEventListener('dragend', onDragEnd, true);
    return () => {
      document.removeEventListener('dragenter', onDragEnter, true);
      document.removeEventListener('dragleave', onDragLeave, true);
      document.removeEventListener('dragover', onDragOver, true);
      document.removeEventListener('drop', onDrop, true);
      document.removeEventListener('dragend', onDragEnd, true);
    };
  }, []);

  return (
    <>
      <Toolbar onAddNode={handleAddNode} />
      <ConnectionOverlay />
      {createPortal(<SettingsPanel />, document.body)}
      {isDragging && (
        <div
          data-researchflow-canvas
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 2000,
            backgroundColor: dragColor + '0a',
            border: `2px dashed ${dragColor}4d`,
            borderRadius: 8,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: 4,
          }}
        >
          <span style={{
            fontSize: 14,
            color: `${dragColor}80`,
            fontWeight: 600,
            fontFamily: 'system-ui, sans-serif',
            pointerEvents: 'none',
          }}>
            松开鼠标放置节点
          </span>
        </div>
      )}
      {selectedNode && createPortal(
        <NodeDetail
          node={selectedNode}
          onClose={handleClose}
          onExecute={runNode}
          onCancel={cancelNode}
          onUpdateConfig={handleUpdateConfig}
          updateNodeProps={updateNodeProps}
        />,
        document.body
      )}
    </>
  );
}

export function Canvas() {
  return (
    <div
      data-canvas-drop-zone
      className="h-full w-full"
      style={{ position: 'relative' }}
    >
      <Tldraw
        shapeUtils={shapeUtils}
        components={{ MainMenu: CustomMainMenu }}
      >
        <CanvasInner />
      </Tldraw>
    </div>
  );
}
