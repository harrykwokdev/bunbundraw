'use client';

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
import { useSettingsStore } from '@/store/settings-store';
import { getModule } from '@researchflow/shared';
import { useCanvasNodes } from './hooks/useCanvasNodes';

const shapeUtils = [DataNodeShapeUtil, FunctionNodeShapeUtil];

const SAVE_DEBOUNCE_MS = 1000;

function CanvasInner() {
  const editor = useEditor();
  const { getNodes, getNode, updateNodeProps } = useCanvasNodes();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const prevLenRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One AbortController per in-flight execute, keyed by the node the run was
  // started from — lets the "取消" button stop the SSE request (and, via the
  // closed connection, the server-side LLM calls).
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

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

  const handleExecute = useCallback(
    async (nodeId: string) => {
      const wid = useWorkflowStore.getState().workflowId;
      if (!wid) return;

      const allStoreNodes = getNodes();
      const node = allStoreNodes.find((n) => n.id === nodeId);
      const nodeConfig = (node?.config ?? {}) as Record<string, unknown>;

      let llmConfig: import('@/store/settings-store').LLMConfig | undefined;

      // Tool-style data nodes (arxiv-search, web-fetch) execute server-side
      // without an LLM. Skip API-key validation for them entirely.
      const isToolDataNode =
        node?.type === 'arxiv-search' ||
        node?.type === 'web-fetch' ||
        node?.type === 'library-search';

      if (isToolDataNode) {
        // no llm setup required
      } else if (node?.type === 'idea-gen') {
        const ideaSlots = Array.isArray(nodeConfig.ideaSlots)
          ? (nodeConfig.ideaSlots as { style: string; llmConfigId?: string }[])
          : [];
        const missingSlot = ideaSlots.findIndex(
          (s) => !s.llmConfigId || !useSettingsStore.getState().settings.configs.find((c) => c.id === s.llmConfigId && c.apiKey)
        );
        if (missingSlot >= 0) {
          updateNodeProps(nodeId, {
            status: 'error',
            errorMessage: `Idea #${missingSlot + 1} 未选择模型，请在右侧面板配置`,
          });
          return;
        }
      } else {
        if (nodeConfig._llmConfigId && typeof nodeConfig._llmConfigId === 'string') {
          llmConfig = useSettingsStore.getState().settings.configs.find(
            (c) => c.id === nodeConfig._llmConfigId
          );
        }
        if (!llmConfig?.apiKey) {
          updateNodeProps(nodeId, {
            status: 'error',
            errorMessage: nodeConfig._llmConfigId ? 'API Key 无效，请检查配置' : '请先在节点上选择模型',
          });
          return;
        }
      }

      const allNodes = getNodes();
      const batchPayload = {
        workflowId: wid,
        nodes: allNodes.map((n) => ({
          id: n.id,
          workflowId: wid,
          type: n.type,
          positionX: n.x,
          positionY: n.y,
          inputData: n.inputData,
          outputData: n.outputData,
          config: n.config,
          status: n.status,
        })),
      };
      await fetch('/api/nodes/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchPayload),
      }).catch((err) => { console.error('[API] Failed to batch sync nodes:', err); });

      const currentConnections = useWorkflowStore.getState().connections;
      await fetch('/api/connections', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId: wid }),
      }).catch((err) => { console.error('[API] Failed to clear connections:', err); });
      for (const conn of currentConnections) {
        await fetch('/api/connections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...conn, workflowId: wid }),
        }).catch((err) => { console.error('[API] Failed to sync connection:', err); });
      }

      updateNodeProps(nodeId, { status: 'running', errorMessage: '' });

      const abortController = new AbortController();
      abortControllersRef.current.set(nodeId, abortController);
      let streamFlushTimer: ReturnType<typeof setInterval> | null = null;

      try {
        const customPrompts = useSettingsStore.getState().settings.promptTemplates;
        let requestBody: Record<string, unknown>;
        if (isToolDataNode) {
          // Tool data nodes don't need LLM settings — engine will call
          // executor.execute() without invoking any LLM.
          requestBody = { workflowId: wid, nodeId, customPrompts };
        } else if (node?.type === 'idea-gen') {
          const ideaSlots = (nodeConfig.ideaSlots ?? []) as { style: string; llmConfigId?: string }[];
          const slotLlmSettings: Record<number, { provider: string; apiKey: string; model: string; baseUrl: string }> = {};
          ideaSlots.forEach((slot, i) => {
            const cfg = useSettingsStore.getState().settings.configs.find((c) => c.id === slot.llmConfigId);
            if (cfg) {
              slotLlmSettings[i] = { provider: cfg.provider || 'openai', apiKey: cfg.apiKey, model: cfg.model, baseUrl: cfg.baseUrl };
            }
          });
          requestBody = { workflowId: wid, nodeId, slotLlmSettings, customPrompts };
        } else {
          requestBody = {
            workflowId: wid,
            nodeId,
            llmSettings: {
              provider: llmConfig!.provider || 'openai',
              apiKey: llmConfig!.apiKey,
              model: llmConfig!.model,
              baseUrl: llmConfig!.baseUrl,
            },
            customPrompts,
          };
        }

        const res = await fetch('/api/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: abortController.signal,
        });

        if (!res.ok) {
          const text = await res.text();
          let errMsg = '执行失败';
          try { errMsg = JSON.parse(text).error ?? errMsg; } catch { /* non-JSON error response */ }
          updateNodeProps(nodeId, { status: 'error', errorMessage: errMsg });
          return;
        }

        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let lastChunkNodeId: string | null = null;
        let lastChunkText = '';
        const pendingUpdates = new Map<string, string>();
        streamFlushTimer = setInterval(() => {
          if (pendingUpdates.size > 0) {
            for (const [nid, text] of pendingUpdates) {
              updateNodeProps(nid, { outputData: text, status: 'running' });
            }
            pendingUpdates.clear();
          }
        }, 100);

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop()!;

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const payload = line.slice(6).trim();
            if (payload === '[DONE]') continue;

            let evt: Record<string, unknown>;
            try { evt = JSON.parse(payload); } catch { /* malformed SSE data */ continue; }

            if (evt.type === 'chunk' && typeof evt.text === 'string') {
              const nid = evt.nodeId as string;
              lastChunkNodeId = nid;
              lastChunkText = evt.text;
              pendingUpdates.set(nid, evt.text);
            } else if (evt.type === 'done') {
              if (streamFlushTimer) { clearInterval(streamFlushTimer); streamFlushTimer = null; }
              for (const [nid, text] of pendingUpdates) {
                updateNodeProps(nid, { outputData: text, status: 'running' });
              }
              pendingUpdates.clear();
              if (lastChunkNodeId) {
                updateNodeProps(lastChunkNodeId, { status: 'done', outputData: lastChunkText });
              }
              const childNodes = evt.createdChildNodes as Array<Record<string, unknown>> | undefined;
              if (childNodes && childNodes.length > 0) {
                for (const child of childNodes) {
                  const childId = child.id as string;
                  const shapeId = childId as unknown as import('tldraw').TLShapeId;
                  const alreadyExists = !!editor.getShape(shapeId);
                  if (alreadyExists) continue;

                  // Resolve shape type from the module registry — child can be
                  // either a data or a function node (planner creates a mix).
                  let shapeType: 'data-node' | 'function-node' = 'data-node';
                  try {
                    const mod = getModule(child.type as string);
                    shapeType = mod.category === 'function' ? 'function-node' : 'data-node';
                  } catch { /* unknown module type → default to data */ }

                  editor.createShape({
                    type: shapeType,
                    id: shapeId,
                    x: child.positionX as number,
                    y: child.positionY as number,
                    props: { moduleType: child.type as string },
                  });
                  editor.updateShape({
                    id: shapeId,
                    type: shapeType,
                    props: {
                      status: (child.status as string) || 'idle',
                      inputData: (child.inputData as string) || '',
                      outputData: (child.outputData as string) || '',
                      config: (child.config as string) || '',
                      errorMessage: '',
                    },
                  });
                }
              }
              const childConns = evt.createdChildConnections as Array<Record<string, unknown>> | undefined;
              if (childConns) {
                for (const conn of childConns) {
                  const storeConns = useWorkflowStore.getState().connections;
                  if (!storeConns.some((c) => c.id === conn.id)) {
                    useWorkflowStore.getState().addConnection({
                      id: conn.id as string,
                      sourceNodeId: conn.sourceNodeId as string,
                      sourcePort: conn.sourcePort as string,
                      targetNodeId: conn.targetNodeId as string,
                      targetPort: conn.targetPort as string,
                    });
                  }
                }
              }
            } else if (evt.type === 'error') {
              if (streamFlushTimer) { clearInterval(streamFlushTimer); streamFlushTimer = null; }
              pendingUpdates.clear();
              const targetId = (evt.nodeId as string) || nodeId;
              updateNodeProps(targetId, {
                status: 'error',
                errorMessage: (evt.error as string) ?? '执行失败',
              });
            }
          }
        }

        if (streamFlushTimer) { clearInterval(streamFlushTimer); streamFlushTimer = null; }

        const nodeNow = getNode(nodeId);
        if (nodeNow && nodeNow.status === 'running') {
          updateNodeProps(nodeId, { status: 'done' });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // User-initiated cancel — let the post-run DB sync below reconcile
          // statuses (the engine marks the in-flight node as interrupted).
        } else {
          updateNodeProps(nodeId, {
            status: 'error',
            errorMessage: err instanceof Error ? err.message : '网络请求失败',
          });
        }
      } finally {
        if (streamFlushTimer) { clearInterval(streamFlushTimer); streamFlushTimer = null; }
        abortControllersRef.current.delete(nodeId);
        try {
          const finalRes = await fetch(`/api/nodes/${wid}`);
          if (finalRes.ok) {
            const dbNodes: Record<string, unknown>[] = await finalRes.json();
            for (const dbNode of dbNodes) {
              let parsedOutput: unknown = undefined;
              if (dbNode.outputData) {
                try { parsedOutput = JSON.parse(dbNode.outputData as string); } catch { parsedOutput = dbNode.outputData; }
              }
              updateNodeProps(dbNode.id as string, {
                status: ((dbNode.status as string) || 'idle') as import('@/store/workflow-store').WorkflowNode['status'],
                outputData: parsedOutput,
                errorMessage: (dbNode.errorMessage as string) ?? undefined,
              });
            }
          }
          const dbConnsRes = await fetch(`/api/connections?workflowId=${wid}`);
          if (dbConnsRes.ok) {
            const dbConns = await dbConnsRes.json();
            const storeConnIds = new Set(useWorkflowStore.getState().connections.map((c) => c.id));
            for (const conn of dbConns) {
              if (!storeConnIds.has(conn.id as string)) {
                useWorkflowStore.getState().addConnection({
                  id: conn.id as string,
                  sourceNodeId: conn.sourceNodeId as string,
                  sourcePort: conn.sourcePort as string,
                  targetNodeId: conn.targetNodeId as string,
                  targetPort: conn.targetPort as string,
                });
              }
            }
          }
        } catch { /* best-effort sync after execute */ }
      }
    },
    [editor, getNodes, getNode, updateNodeProps],
  );

  const handleCancel = useCallback((nodeId: string) => {
    abortControllersRef.current.get(nodeId)?.abort();
  }, []);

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
          onExecute={handleExecute}
          onCancel={handleCancel}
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
