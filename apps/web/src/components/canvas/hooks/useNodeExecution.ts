import { useCallback, useRef } from 'react';
import type { Editor, TLShapeId } from 'tldraw';
import { getModule } from '@researchflow/shared';
import { useWorkflowStore } from '@/store/workflow-store';
import { useSettingsStore, type LLMConfig } from '@/store/settings-store';
import type { WorkflowNode } from '@/store/workflow-store';

interface UseNodeExecutionDeps {
  editor: Editor;
  getNodes: () => WorkflowNode[];
  getNode: (id: string) => WorkflowNode | undefined;
  updateNodeProps: (id: string, updates: Partial<WorkflowNode>) => void;
}

const STREAM_FLUSH_MS = 100;

/**
 * Node types that run server-side without any LLM, so no model config is
 * required to start them: tool data nodes pull from the outside world, and
 * library-save just persists upstream output.
 */
const NO_LLM_TYPES = new Set(['arxiv-search', 'web-fetch', 'library-search', 'library-save']);

type RunPlan =
  | { ok: true; requestBody: Record<string, unknown> }
  | { ok: false; errorMessage: string };

/**
 * Build the /api/execute request body for a node, validating that the
 * required LLM config (or per-slot configs, for idea-gen) is present.
 * No-LLM nodes run server-side without a model. Returns either a ready
 * request body or an error message to surface on the node.
 */
function planRun(
  node: WorkflowNode | undefined,
  nodeId: string,
  wid: string,
  customPrompts: Record<string, string>,
): RunPlan {
  if (node && NO_LLM_TYPES.has(node.type)) {
    return { ok: true, requestBody: { workflowId: wid, nodeId, customPrompts } };
  }

  const nodeConfig = (node?.config ?? {}) as Record<string, unknown>;
  const configs = useSettingsStore.getState().settings.configs;

  if (node?.type === 'idea-gen') {
    const ideaSlots = Array.isArray(nodeConfig.ideaSlots)
      ? (nodeConfig.ideaSlots as { style: string; llmConfigId?: string }[])
      : [];
    const missingSlot = ideaSlots.findIndex(
      (s) => !s.llmConfigId || !configs.find((c) => c.id === s.llmConfigId && c.apiKey),
    );
    if (missingSlot >= 0) {
      return { ok: false, errorMessage: `Idea #${missingSlot + 1} 未选择模型，请在右侧面板配置` };
    }
    const slotLlmSettings: Record<number, { provider: string; apiKey: string; model: string; baseUrl: string }> = {};
    ideaSlots.forEach((slot, i) => {
      const cfg = configs.find((c) => c.id === slot.llmConfigId);
      if (cfg) {
        slotLlmSettings[i] = { provider: cfg.provider || 'openai', apiKey: cfg.apiKey, model: cfg.model, baseUrl: cfg.baseUrl };
      }
    });
    return { ok: true, requestBody: { workflowId: wid, nodeId, slotLlmSettings, customPrompts } };
  }

  let llmConfig: LLMConfig | undefined;
  if (typeof nodeConfig._llmConfigId === 'string') {
    llmConfig = configs.find((c) => c.id === nodeConfig._llmConfigId);
  }
  if (!llmConfig?.apiKey) {
    return {
      ok: false,
      errorMessage: nodeConfig._llmConfigId ? 'API Key 无效，请检查配置' : '请先在节点上选择模型',
    };
  }
  return {
    ok: true,
    requestBody: {
      workflowId: wid,
      nodeId,
      llmSettings: {
        provider: llmConfig.provider || 'openai',
        apiKey: llmConfig.apiKey,
        model: llmConfig.model,
        baseUrl: llmConfig.baseUrl,
      },
      customPrompts,
    },
  };
}

/**
 * Push the current canvas graph to the server before a run.
 *
 * Nodes are upserted via /api/nodes/batch. Connections are reconciled with a
 * diff against what the DB already has (add missing, delete stale) instead of
 * the old "delete every connection then re-POST" which was both wasteful and
 * racy with the engine reading mid-rewrite.
 */
async function syncGraph(wid: string, nodes: WorkflowNode[]): Promise<void> {
  const batchPayload = {
    workflowId: wid,
    nodes: nodes.map((n) => ({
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

  const storeConns = useWorkflowStore.getState().connections;
  const storeIds = new Set(storeConns.map((c) => c.id));

  let dbConns: Array<{ id: string }> = [];
  try {
    const res = await fetch(`/api/connections?workflowId=${wid}`);
    if (res.ok) dbConns = await res.json();
  } catch (err) {
    console.error('[API] Failed to read connections for sync:', err);
  }
  const dbIds = new Set(dbConns.map((c) => c.id));

  await Promise.all([
    ...storeConns
      .filter((c) => !dbIds.has(c.id))
      .map((conn) =>
        fetch('/api/connections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...conn, workflowId: wid }),
        }).catch((err) => { console.error('[API] Failed to create connection:', err); }),
      ),
    ...dbConns
      .filter((c) => !storeIds.has(c.id))
      .map((conn) =>
        fetch('/api/connections', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: conn.id }),
        }).catch((err) => { console.error('[API] Failed to delete connection:', err); }),
      ),
  ]);
}

/** Materialise planner/idea-gen child nodes streamed back in the done event. */
function materialiseChildNodes(
  editor: Editor,
  childNodes: Array<Record<string, unknown>>,
): void {
  for (const child of childNodes) {
    const shapeId = child.id as unknown as TLShapeId;
    if (editor.getShape(shapeId)) continue;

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

function addChildConnections(childConns: Array<Record<string, unknown>>): void {
  const store = useWorkflowStore.getState();
  for (const conn of childConns) {
    if (store.connections.some((c) => c.id === conn.id)) continue;
    store.addConnection({
      id: conn.id as string,
      sourceNodeId: conn.sourceNodeId as string,
      sourcePort: conn.sourcePort as string,
      targetNodeId: conn.targetNodeId as string,
      targetPort: conn.targetPort as string,
    });
  }
}

/**
 * After a run finishes (or is cancelled), pull authoritative node statuses and
 * connections from the DB so the canvas reflects what the engine actually did.
 */
async function reconcileFromDb(
  wid: string,
  updateNodeProps: (id: string, updates: Partial<WorkflowNode>) => void,
): Promise<void> {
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
          status: ((dbNode.status as string) || 'idle') as WorkflowNode['status'],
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

/**
 * Owns node execution: validation → graph sync → SSE streaming → DB reconcile,
 * plus per-run cancellation. Extracted from Canvas so the component stays a
 * thin view layer.
 */
export function useNodeExecution({ editor, getNodes, getNode, updateNodeProps }: UseNodeExecutionDeps) {
  // One AbortController per in-flight run, keyed by the start node — lets the
  // "取消" button abort the SSE request, which closes the connection and trips
  // the server's request signal to stop in-flight LLM calls.
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

  const runNode = useCallback(
    async (nodeId: string) => {
      const wid = useWorkflowStore.getState().workflowId;
      if (!wid) return;

      const node = getNodes().find((n) => n.id === nodeId);
      const customPrompts = useSettingsStore.getState().settings.promptTemplates;

      const plan = planRun(node, nodeId, wid, customPrompts);
      if (!plan.ok) {
        updateNodeProps(nodeId, { status: 'error', errorMessage: plan.errorMessage });
        return;
      }

      await syncGraph(wid, getNodes());

      updateNodeProps(nodeId, { status: 'running', errorMessage: '' });

      const abortController = new AbortController();
      abortControllersRef.current.set(nodeId, abortController);
      let streamFlushTimer: ReturnType<typeof setInterval> | null = null;

      try {
        const res = await fetch('/api/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(plan.requestBody),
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
        }, STREAM_FLUSH_MS);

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
              if (childNodes && childNodes.length > 0) materialiseChildNodes(editor, childNodes);
              const childConns = evt.createdChildConnections as Array<Record<string, unknown>> | undefined;
              if (childConns) addChildConnections(childConns);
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
          // User-initiated cancel — the post-run reconcile below picks up the
          // engine's interrupted status rather than surfacing a fake error.
        } else {
          updateNodeProps(nodeId, {
            status: 'error',
            errorMessage: err instanceof Error ? err.message : '网络请求失败',
          });
        }
      } finally {
        if (streamFlushTimer) { clearInterval(streamFlushTimer); streamFlushTimer = null; }
        abortControllersRef.current.delete(nodeId);
        await reconcileFromDb(wid, updateNodeProps);
      }
    },
    [editor, getNodes, getNode, updateNodeProps],
  );

  const cancelNode = useCallback((nodeId: string) => {
    abortControllersRef.current.get(nodeId)?.abort();
  }, []);

  return { runNode, cancelNode };
}
