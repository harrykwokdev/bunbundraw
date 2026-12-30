import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createShapeId, Tldraw, useEditor, useValue, type TLShapeId } from 'tldraw';
import { Maximize, Settings, Sparkles } from 'lucide-react';
import { canAskAbout, positionForAgent, type AgentRequest } from '@/lib/canvas-agent';
import { DEMO_MODE } from '@/lib/demo';
import { demoGraph } from '@/lib/demo-graph';
import { AgentComposer } from './AgentComposer';
import { useSettingsStore } from '@/store/settings-store';
import { executionGraph, getModule, hasResult, isPlanStep, type ResearchRound } from '@researchflow/shared';
import { ContinueResearch } from './ContinueResearch';
import 'tldraw/tldraw.css';
import { DataNodeShapeUtil } from './shapes/DataNodeShape';
import { FunctionNodeShapeUtil } from './shapes/FunctionNodeShape';
import { RunStatus } from './RunStatus';
import { applyRecords, fitWorkflow } from './apply-graph';
import { Toolbar } from './Toolbar';
import { CustomMainMenu } from './CustomMainMenu';
import { ConnectionOverlay } from './ConnectionOverlay';
import { SettingsPanel } from '../settings/SettingsPanel';
import { useWorkflowStore } from '@/store/workflow-store';
import { useCanvasNodes } from './hooks/useCanvasNodes';
import { syncGraph, useNodeExecution } from './hooks/useNodeExecution';
import { invalidateDownstreamNodes, invalidateNodeAndDownstream } from './graph-state';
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
          : DEMO_MODE ? '仅本页' : '自动保存';

  return (
    <div
      className="rf-workflow-info"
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
        pointerEvents: 'auto',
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
        {saveError || statusLabel}
      </span>
    </div>
  );
}

function CanvasInner() {
  const editor = useEditor();
  const { getNodes, getNode, updateNodeProps } = useCanvasNodes();
  const { runNode, cancelNode } = useNodeExecution({ editor, getNodes, updateNodeProps });
  const nodes = useValue('workflow nodes', getNodes, [getNodes]);
  const selection = useValue('selected nodes', () => editor.getSelectedShapeIds(), [editor]);
  const selected = nodes.filter((n) => selection.includes(n.id as TLShapeId));
  const [composer, setComposer] = useState<string[] | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [resume, setResume] = useState<ResearchRound>();
  const [dismissed, setDismissed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [highlight, setHighlight] = useState<string[]>([]);
  useEffect(() => {
    if (highlight.length === 0) return;
    const timer = setTimeout(() => setHighlight([]), 2600);
    return () => clearTimeout(timer);
  }, [highlight]);
  const running = useWorkflowStore((s) => s.run?.status === 'running');
  const welcome = !nodes.length && !dismissed;
  const composing = welcome || composer !== null;
  const selectedNode = selection.length === 1 ? selected[0] : undefined;
  const selectedNodeId = selectedNode?.id;
  const askable = selected.filter(canAskAbout);
  const openComposer = () => setComposer(askable.map((node) => node.id));
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [blankSnapshot] = useState(() => editor.store.getStoreSnapshot());
  const hydratingRef = useRef(false);
  const hydratedWorkflowIdRef = useRef<string | null>(null);

  const connections = useWorkflowStore((s) => s.connections);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const reviewing = reviewId === selectedNodeId && selectedNode?.type === 'ask' && hasResult(selectedNode)
    && !running && !!workflowId;
  useEffect(() => {
    if (!reviewing) setReviewId(null);
  }, [reviewing]);
  const pendingSnapshot = useWorkflowStore((s) => s.pendingSnapshot);
  const setSaveStatus = useWorkflowStore((s) => s.setSaveStatus);

  const panelWidth = selectedNode
    ? getModule(selectedNode.type).category === 'function' ? 'var(--rf-panel-w-func)' : 'var(--rf-panel-w-data)'
    : null;

  const focusIds = useRef<Set<string> | null>(null);
  const focusNode = useCallback((id: string) => {
    const shapeId = id as TLShapeId;
    const bounds = editor.getShapePageBounds(shapeId);
    if (!bounds) return;
    editor.select(shapeId);
    if (getNode(id)?.type === 'planner') {
      const ids = new Set(getNodes().filter((n) => isPlanStep(n, id)).map((n) => n.id));
      if (ids.size) {
        ids.add(id);
        requestAnimationFrame(() => fitWorkflow(editor, ids));
        return;
      }
    }
    editor.zoomToBounds(bounds, { targetZoom: 1, animation: { duration: 200 } });
  }, [editor, getNode, getNodes]);
  const inputs = selectedNodeId ? connections
    .filter((edge) => edge.targetNodeId === selectedNodeId)
    .map((edge) => getNode(edge.sourceNodeId)).filter((node) => node !== undefined) : [];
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
        editor.store.loadStoreSnapshot(blankSnapshot);
      }
      if (pendingSnapshot.nodes) applyRecords(editor, pendingSnapshot.nodes);
      editor.selectNone();
      const params = new URL(location.href).searchParams;
      const linked = params.get('workflow') === workflowId && params.get('node');
      if (linked && pendingSnapshot.nodes?.some((node) => node.id === linked)) {
        focusIds.current = new Set(pendingSnapshot.nodes.map((node) => node.id));
        editor.select(linked as TLShapeId);
      }
      setComposer(null);
      setReviewId(null);
      setDismissed(false);
      hydratedWorkflowIdRef.current = workflowId;
    } finally {
      useWorkflowStore.getState().setPendingSnapshot(null);
      queueMicrotask(() => {
        hydratingRef.current = false;
      });
    }
  }, [editor, pendingSnapshot, workflowId, blankSnapshot]);

  useEffect(() => {
    if (pendingSnapshot || !workflowId || hydratedWorkflowIdRef.current !== workflowId) return;
    const url = new URL(location.href);
    if (url.searchParams.get('workflow') !== workflowId) return;
    if (selectedNodeId) url.searchParams.set('node', selectedNodeId);
    else url.searchParams.delete('node');
    history.replaceState(history.state, '', url);
  }, [workflowId, selectedNodeId, pendingSnapshot]);

  // Document snapshots do not include the last viewport. Frame the whole
  // graph once the panel has closed and the editor has its final width.
  useEffect(() => {
    if (!workflowId || pendingSnapshot || hydratedWorkflowIdRef.current !== workflowId) return;
    const frame = requestAnimationFrame(() => {
      if (!editor.getSelectedShapeIds().length) fitWorkflow(editor, undefined, false);
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, pendingSnapshot, workflowId]);

  const saveQueue = useRef(Promise.resolve());
  const persistWorkflow = useCallback(async () => {
    if (DEMO_MODE) return;
    if (useWorkflowStore.getState().run?.status === 'running') return;
    if (!workflowId || hydratedWorkflowIdRef.current !== workflowId) return;
    setSaveStatus('saving');
    const save = saveQueue.current.then(async () => {
      if (hydratedWorkflowIdRef.current !== workflowId) return;
      await syncGraph(workflowId, getNodes(), editor.store.getStoreSnapshot());
    });
    saveQueue.current = save.catch(() => {});
    try {
      await save;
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
    if (DEMO_MODE) return;
    if (useWorkflowStore.getState().run?.status === 'running') return;
    if (hydratingRef.current || hydratedWorkflowIdRef.current !== workflowId) return;
    setSaveStatus('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void persistWorkflow().catch((error) => {
        console.error('[API] Failed to persist workflow:', error);
      });
    }, SAVE_DEBOUNCE_MS);
  }, [persistWorkflow, workflowId, setSaveStatus]);

  useEffect(() => {
    if (!workflowId) return;
    const unlisten = editor.store.listen(({ changes }) => {
      if (hydratingRef.current) return;
      const removed = new Set(Object.keys(changes.removed));
      if (removed.size && useWorkflowStore.getState().run?.status !== 'running') {
        const store = useWorkflowStore.getState();
        const retained = store.connections.filter((c) => !removed.has(c.sourceNodeId) && !removed.has(c.targetNodeId));
        if (retained.length !== store.connections.length) {
          for (const id of removed) invalidateDownstreamNodes(editor, id);
          store.setConnections(retained);
        }
      }
      schedulePersist();
    }, { scope: 'document', source: 'user' });
    return () => {
      unlisten();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [editor, schedulePersist, workflowId]);

  // Observe the change while the run flag is still set. By the next React effect
  // the server's final links could look like a local edit and trigger a full save.
  useEffect(() => useWorkflowStore.subscribe((state, before) => {
    if (state.connections !== before.connections && state.workflowId === workflowId && !state.pendingSnapshot) {
      schedulePersist();
    }
  }), [workflowId, schedulePersist]);

  const handleClose = useCallback(() => {
    editor.selectNone();
  }, [editor]);

  const handleUpdateConfig = useCallback((nodeId: string, config: Record<string, unknown>) => {
    updateNodeProps(nodeId, { config });
    invalidateNodeAndDownstream(editor, nodeId);
  }, [editor, updateNodeProps]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-canvas-drop-zone]');
    if (!root) return;
    const updateCanvasWidth = () => {
      root.style.width = panelWidth && window.innerWidth >= 760
        ? `calc(100% - ${panelWidth})`
        : '100%';
      // Fit against the resized canvas before tldraw's next resize observer pass.
      editor.updateViewportScreenBounds(editor.getContainer());
    };
    updateCanvasWidth();
    const frame = requestAnimationFrame(() => {
      if (!selectedNodeId) return;
      if (focusIds.current?.has(selectedNodeId)) {
        fitWorkflow(editor, focusIds.current);
        focusIds.current = null;
        return;
      }
      const bounds = editor.getShapePageBounds(selectedNodeId as TLShapeId);
      if (!bounds) return;
      const screen = editor.pageToViewport(bounds.center);
      if (selectedNode?.type === 'planner' && nodes.some((n) => isPlanStep(n, selectedNode.id))) {
        fitWorkflow(editor, new Set([selectedNode.id, ...nodes.filter((n) => isPlanStep(n, selectedNode.id)).map((n) => n.id)]));
      } else if (screen.x > root.clientWidth - 110 || screen.x < 170) {
        editor.centerOnPoint(bounds.center, { animation: { duration: 180 } });
      }
    });
    window.addEventListener('resize', updateCanvasWidth);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', updateCanvasWidth);
      root.style.width = '100%';
    };
  }, [editor, selectedNodeId, panelWidth]);

  function openDemo() {
    if (!DEMO_MODE || !workflowId || nodes.length) return;
    const example = demoGraph(workflowId);
    applyRecords(editor, example.nodes, 'append');
    useWorkflowStore.getState().setConnections(example.connections);
    focusIds.current = new Set(example.nodes.map(n => n.id));
    setComposer(null);
    editor.select(example.answerId as TLShapeId);
  }

  function submitToAgent({ prompt, modelId, sources }: AgentRequest) {
    if (running || !workflowId) return;
    const id = createShapeId();
    const asking = sources.length > 0;
    const config = asking ? { question: prompt, _llmConfigId: modelId, _isolated: true } : { goal: prompt, _llmConfigId: modelId };
    const position = positionForAgent(nodes, sources, editor.getViewportPageBounds().center);
    editor.markHistoryStoppingPoint('agent-request');
    editor.createShape({ id, type: 'function-node', ...position,
      props: { moduleType: asking ? 'ask' : 'planner', config: JSON.stringify(config) } });
    const store = useWorkflowStore.getState();
    if (asking) store.setConnections([...store.connections, ...sources.map((source) => ({
      id: crypto.randomUUID(), sourceNodeId: source.id, targetNodeId: id, sourcePort: 'out', targetPort: 'in',
    }))]);
    setComposer(null);
    focusIds.current = new Set([id, ...sources.map((source) => source.id)]);
    editor.select(id);
    if (!DEMO_MODE) void runNode(id, 'node');
  }

  function editInputs(ids: string[]) {
    if (!selectedNodeId || running) return;
    if (inputs.length === ids.length && inputs.every((node, i) => node.id === ids[i])) return;
    const next = connections.filter((edge) => edge.targetNodeId !== selectedNodeId);
    for (const id of ids) {
      if (!getNode(id)) return;
      const prior = connections.find((edge) => edge.sourceNodeId === id && edge.targetNodeId === selectedNodeId);
      next.push(prior ?? { id: crypto.randomUUID(), sourceNodeId: id, targetNodeId: selectedNodeId,
        sourcePort: 'out', targetPort: 'in' });
    }
    try {
      executionGraph(selectedNodeId, next);
    } catch {
      setSaveStatus('error', '这些材料会形成循环依赖，已保留原有连线');
      return;
    }
    useWorkflowStore.getState().setConnections(next);
    invalidateNodeAndDownstream(editor, selectedNodeId);
  }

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
    if (useWorkflowStore.getState().run?.status === 'running') return;
    const model = useSettingsStore.getState().getActiveProvider();
    const config = getModule(moduleType).requiresLLM && model ? { _llmConfigId: model.id } : {};
    const id = createShapeId();
    editor.createShape({ id, type: shapeType as 'data-node' | 'function-node', x, y,
      props: { moduleType, config: JSON.stringify(config) },
    });
    setComposer(null);
    if (screenX === undefined) editor.select(id);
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
      <RunStatus onFit={() => fitWorkflow(editor)} onFocus={focusNode} onCancel={cancelNode} />
      <Toolbar onAddNode={handleAddNode} />
      <div className="rf-actions" onPointerDown={(e) => e.stopPropagation()}>
        <button className="rf-icon-btn" aria-label="打开设置" title="设置" aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(true)}><Settings size={16} /></button>
        {nodes.length > 0 && <button className="rf-icon-btn" aria-label="缩放到全部节点" title="查看全图"
          onClick={() => fitWorkflow(editor)}><Maximize size={15} /></button>}
        {!composing && !running && !reviewing && <button className="rf-agent-btn" onClick={openComposer}>
          <Sparkles size={15} />{askable.length ? (askable.length === 1 ? '问 Agent' : '提问 · ' + askable.length) : 'Agent'}
        </button>}
      </div>
      {composing && !running && <AgentComposer key={workflowId} nodes={nodes}
        initialSources={composer ?? []} welcome={welcome} onSubmit={submitToAgent} onExample={openDemo}
        onClose={() => { setComposer(null); setDismissed(true); }} onSettings={() => setSettingsOpen(true)} />}
      <ConnectionOverlay highlight={highlight} />
      {reviewing && workflowId && selectedNode && <ContinueResearch key={workflowId + selectedNode.id}
        resume={resume}
        workflowId={workflowId} answer={selectedNode} nodes={nodes} inputs={inputs}
        onApprove={approval => void runNode(selectedNode.id, 'node', approval)}
        settingsOpen={settingsOpen} onSettings={() => setSettingsOpen(true)} onClose={() => setReviewId(null)} />}
      {createPortal(<SettingsPanel open={settingsOpen} setOpen={setSettingsOpen} />, document.body)}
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
      {selectedNode && !reviewing && createPortal(
        <Suspense fallback={null}>
          <NodeDetail
            key={selectedNode.id}
            node={selectedNode}
            inputs={inputs}
            nodes={nodes}
            onSettings={() => setSettingsOpen(true)}
            onAsk={openComposer}
            onContinue={round => { setComposer(null); setResume(round); setReviewId(selectedNode.id); }}
            onEditInputs={editInputs}
            onEditSource={(inputData) => {
              updateNodeProps(selectedNode.id, { inputData, status: 'idle', errorMessage: '', outputData: '' });
              invalidateDownstreamNodes(editor, selectedNode.id);
            }}
            onScope={(isolated) => updateNodeProps(selectedNode.id, {
              config: { ...selectedNode.config, _isolated: isolated },
            })}
            overlayOpen={composing || settingsOpen}
            onHighlight={setHighlight}
            onFit={(ids) => { setHighlight(ids); fitWorkflow(editor, new Set(ids)); }}
            onFocusNode={focusNode}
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
      className="rf-workspace h-full w-full"
      style={{ position: 'relative' }}
    >
      <Tldraw
        shapeUtils={shapeUtils}
        licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY || undefined}
        components={{ ...(!DEMO_MODE && { MainMenu: CustomMainMenu }), StylePanel: null }}
      >
        <CanvasInner />
      </Tldraw>
    </div>
  );
}
