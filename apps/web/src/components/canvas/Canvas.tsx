import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tldraw, useEditor } from 'tldraw';
import 'tldraw/tldraw.css';
import { DataNodeShapeUtil } from './shapes/DataNodeShape';
import { FunctionNodeShapeUtil } from './shapes/FunctionNodeShape';
import { Toolbar } from './Toolbar';
import { CustomMainMenu } from './CustomMainMenu';
import { ConnectionOverlay } from './ConnectionOverlay';
import { SettingsPanel } from '../settings/SettingsPanel';
import { useWorkflowStore } from '@/store/workflow-store';
import { useCanvasNodes } from './hooks/useCanvasNodes';
import { syncGraph, useNodeExecution } from './hooks/useNodeExecution';
import { invalidateDownstreamNodes } from './graph-state';
import type { WorkflowFlushRequest } from '@/lib/workflows';

const shapeUtils = [DataNodeShapeUtil, FunctionNodeShapeUtil];

const NodeDetail = lazy(() =>
  import('../panels/NodeDetail').then((module) => ({
    default: module.NodeDetail,
  })),
);

const SAVE_DEBOUNCE_MS = 1000;

function WorkflowStatusBar() {
  const workflowName = useWorkflowStore((state) => state.workflowName);
  const saveStatus = useWorkflowStore((state) => state.saveStatus);
  const saveError = useWorkflowStore((state) => state.saveError);

  const statusLabel =
    saveStatus === 'saving'
      ? '保存中…'
      : saveStatus === 'saved'
        ? '已保存'
        : saveStatus === 'error'
          ? '保存失败'
          : '自动保存';

  return (
    <div
      role="status"
      title={saveError ?? undefined}
      style={{
        position: 'absolute',
        top: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 950,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        maxWidth: 'min(460px, calc(100vw - 24px))',
        padding: '7px 12px',
        borderRadius: 9,
        border: '1px solid var(--rf-border)',
        background: 'rgba(255, 255, 255, 0.94)',
        boxShadow: 'var(--rf-shadow)',
        fontFamily: 'var(--rf-font-sans)',
        pointerEvents: 'none',
      }}
    >
      <strong style={{ fontSize: 12, color: 'var(--rf-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {workflowName || '未命名工作流'}
      </strong>
      <span style={{ width: 1, height: 12, background: 'var(--rf-border)', flexShrink: 0 }} />
      <span style={{
        fontSize: 11,
        color: saveStatus === 'error' ? 'var(--rf-error)' : saveStatus === 'saved' ? 'var(--rf-success)' : 'var(--rf-text-dim)',
        whiteSpace: 'nowrap',
      }}>
        {statusLabel}
      </span>
    </div>
  );
}

function CanvasInner() {
  const editor = useEditor();
  const { getNodes, getNode, updateNodeProps } = useCanvasNodes();
  const { runNode, cancelNode } = useNodeExecution({ editor, getNodes, getNode, updateNodeProps });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeRevision, setSelectedNodeRevision] = useState(0);
  const prevLenRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blankSnapshotRef = useRef(editor.store.getStoreSnapshot());
  const hydratingRef = useRef(false);
  const hydratedWorkflowIdRef = useRef<string | null>(null);

  const connections = useWorkflowStore((s) => s.connections);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const pendingSnapshot = useWorkflowStore((s) => s.pendingSnapshot);
  const setSaveStatus = useWorkflowStore((s) => s.setSaveStatus);
  const selectedNode = selectedNodeId ? getNode(selectedNodeId) : null;

  void selectedNodeRevision;

  useEffect(() => {
    const handler = () => {
      const selectedIds = editor.getSelectedShapeIds();
      if (selectedIds.length === 1) {
        const shapeId = selectedIds[0];
        const shape = editor.getShape(shapeId);
        if (shape && (shape.type === 'data-node' || shape.type === 'function-node')) {
          const moduleType = (shape.props as Record<string, unknown>).moduleType as string;
          if (moduleType === 'text-input') {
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
    if (!selectedNodeId) return;
    const unlisten = editor.store.listen(() => {
      setSelectedNodeRevision((revision) => revision + 1);
    }, { scope: 'document' });
    return unlisten;
  }, [editor, selectedNodeId]);

  useEffect(() => {
    if (!pendingSnapshot || pendingSnapshot.workflowId !== workflowId) return;

    hydratingRef.current = true;
    try {
      const snap = pendingSnapshot.snapshot as { store?: Record<string, unknown> } | null;
      if (snap?.store && typeof snap.store === 'object') {
        editor.store.loadStoreSnapshot(
          snap as Parameters<typeof editor.store.loadStoreSnapshot>[0]
        );
      } else {
        editor.store.loadStoreSnapshot(blankSnapshotRef.current);
      }
      editor.selectNone();
      setSelectedNodeId(null);
      hydratedWorkflowIdRef.current = workflowId;
    } finally {
      useWorkflowStore.getState().setPendingSnapshot(null);
      queueMicrotask(() => {
        hydratingRef.current = false;
      });
    }
  }, [editor, pendingSnapshot, workflowId]);

  const persistWorkflow = useCallback(async () => {
    if (!workflowId || hydratedWorkflowIdRef.current !== workflowId) return;
    const snapshot = editor.store.getStoreSnapshot();
    setSaveStatus('saving');
    try {
      await syncGraph(workflowId, getNodes(), snapshot);
      setSaveStatus('saved');
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存画布失败';
      setSaveStatus('error', message);
      throw error;
    }
  }, [editor, getNodes, setSaveStatus, workflowId]);

  useEffect(() => {
    const flush = (event: Event) => {
      const request = (event as CustomEvent<WorkflowFlushRequest>).detail;
      request.handled = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      void persistWorkflow().then(request.resolve, request.reject);
    };
    window.addEventListener('researchflow-save-now', flush);
    return () => window.removeEventListener('researchflow-save-now', flush);
  }, [persistWorkflow]);

  const schedulePersist = useCallback(() => {
    if (hydratingRef.current || hydratedWorkflowIdRef.current !== workflowId) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void persistWorkflow().catch((error) => {
        console.error('[API] Failed to persist workflow:', error);
      });
    }, SAVE_DEBOUNCE_MS);
  }, [persistWorkflow, workflowId]);

  useEffect(() => {
    if (!workflowId) return;
    const unlisten = editor.store.listen(schedulePersist, { scope: 'document' });
    return () => {
      unlisten();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [editor, schedulePersist, workflowId]);

  const previousConnectionsRef = useRef(connections);
  useEffect(() => {
    if (previousConnectionsRef.current === connections) return;
    previousConnectionsRef.current = connections;
    schedulePersist();
  }, [connections, schedulePersist]);

  const handleClose = useCallback(() => {
    setSelectedNodeId(null);
    editor.selectNone();
  }, [editor]);

  const handleUpdateConfig = useCallback((nodeId: string, config: Record<string, unknown>) => {
    updateNodeProps(nodeId, {
      config,
      status: 'idle',
      outputData: '',
      errorMessage: '',
    });
    invalidateDownstreamNodes(editor, nodeId);
  }, [editor, updateNodeProps]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-canvas-drop-zone]');
    if (!root) return;
    const updateCanvasWidth = () => {
      root.style.width = selectedNode && window.innerWidth >= 760
        ? 'calc(100% - min(480px, 100vw))'
        : '100%';
    };
    updateCanvasWidth();
    window.addEventListener('resize', updateCanvasWidth);
    return () => {
      window.removeEventListener('resize', updateCanvasWidth);
      root.style.width = '100%';
    };
  }, [editor, selectedNodeId]);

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
      <WorkflowStatusBar />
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
        <Suspense fallback={null}>
          <NodeDetail
            node={selectedNode}
            onClose={handleClose}
            onExecute={runNode}
            onCancel={cancelNode}
            onUpdateConfig={handleUpdateConfig}
            updateNodeProps={updateNodeProps}
          />
        </Suspense>,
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
        licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY || undefined}
        components={{ MainMenu: CustomMainMenu, StylePanel: null }}
      >
        <CanvasInner />
      </Tldraw>
    </div>
  );
}
