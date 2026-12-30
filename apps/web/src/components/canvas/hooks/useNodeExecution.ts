import type { Confirmation, RunScope } from '@researchflow/shared';
import type { TLShapeId } from 'tldraw';
import { nodeTitle } from '@/lib/canvas-agent';
import { useCallback, useRef } from 'react';
import type { Editor } from 'tldraw';
import { useWorkflowStore, type WorkflowNode, type RunNotice } from '@/store/workflow-store';
import { useSettingsStore } from '@/store/settings-store';
import { flushActiveWorkflow, loadGraph } from '@/lib/workflows';
import { planRun, NodeSetupError } from '@/lib/run-plan';
import { runEvents } from '@/lib/run-events';
import { applyRecords, fitWorkflow } from '../apply-graph';

interface UseNodeExecutionDeps {
  editor: Editor;
  getNodes: () => WorkflowNode[];
  updateNodeProps: (id: string, updates: Partial<WorkflowNode>) => void;
}

export async function syncGraph(
  wid: string,
  nodes: WorkflowNode[],
  canvasState: unknown,
): Promise<void> {
  const payload = {
    workflowId: wid,
    revision: useWorkflowStore.getState().revision,
    canvasState,
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.type,
      positionX: n.x,
      positionY: n.y,
      inputData: n.inputData,
      outputData: n.outputData,
      config: n.config,
      status: n.status,
      errorMessage: n.errorMessage ?? null,
    })),
    connections: useWorkflowStore.getState().connections,
  };
  const response = await fetch('/api/nodes/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || '同步工作流失败');
  }
  const { revision } = await response.json();
  const current = useWorkflowStore.getState();
  if (current.workflowId === wid && current.revision === payload.revision) useWorkflowStore.setState({ revision });
}

export function useNodeExecution({ editor, getNodes, updateNodeProps }: UseNodeExecutionDeps) {
  const current = useRef<{ workflowId: string; runId: string; controller: AbortController } | null>(null);

  const runNode = useCallback(async (nodeId: string, scope: RunScope = 'branch', approval?: Confirmation) => {
    const { workflowId, connections, setRun, setConnections } = useWorkflowStore.getState();
    if (!workflowId || current.current) return;
    const nodes = getNodes();
    let notice: RunNotice = { status: 'running', total: 0, completed: 0, cached: 0, failed: 0, blocked: 0 };
    const pending = new Map<string, string>();
    const completed = new Set<string>();
    const cached = new Set<string>();
    const failed = new Set<string>();
    const running = new Set<string>();
    const controller = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    let started = false;
    const active = () => useWorkflowStore.getState().workflowId === workflowId;
    try {
      const { request, order } = approval ? {
        request: approval, order: [...approval.sourceIds, approval.proposal.answer.id,
          ...(approval.proposal.search ? [approval.proposal.search.id] : [])],
      } : planRun(workflowId, nodeId, nodes, connections, useSettingsStore.getState().settings, scope);
      if (approval && (approval.workflowId !== workflowId || approval.revision !== useWorkflowStore.getState().revision)) {
        throw new Error('画布已变更，请重新诊断');
      }
      notice = { ...notice, scope, startId: nodeId,
        generatedPlan: scope !== 'plan' && nodes.some((n) => n.id === nodeId && n.type === 'planner') };
      notice.total = order.length + (approval ? 1 : 0);
      current.current = { workflowId, runId: request.runId!, controller };
      // Flush before publishing running state. Autosave is paused while streaming.
      const saving = approval ? Promise.resolve() : flushActiveWorkflow();
      setRun(notice);
      await saving;
      if (!active()) return;
      controller.signal.throwIfAborted();
      const response = await fetch(approval ? '/api/diagnosis/confirm' : '/api/execute', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request), signal: controller.signal,
      });
      started = response.ok;
      if (approval && response.status === 409) {
        notice = { ...notice, declinedBeforeStart: true, total: 0 };
      }
      timer = setInterval(() => {
        if (!active() || !pending.size) return;
        editor.store.mergeRemoteChanges(() => editor.run(() => {
          for (const [id, text] of pending) updateNodeProps(id, { outputData: text });
        }, { history: 'ignore' }));
        pending.clear();
      }, 100);
      for await (const event of runEvents(response, approval?.runId)) {
        if (!active()) return;
        if (event.type === 'branch') {
          if (!approval) throw new Error('收到意外的分支');
          applyRecords(editor, event.nodes, 'append');
          setConnections([...connections, ...event.connections]);
          editor.select(approval.proposal.answer.id as TLShapeId);
          fitWorkflow(editor, new Set([nodeId, ...order]));
        } else if (event.type === 'review') {
          if (!approval || event.draft.id !== approval.proposal.answer.id) throw new Error('复核对象与提案不符');
          applyRecords(editor, [event.draft], 'append');
          notice = { ...notice, activeId: event.draft.id, activeLabel: '复核引文与结论' };
          setRun(notice);
        } else if (event.type === 'chunk') {
          pending.set(event.nodeId, event.text);
        } else if (event.type === 'node') {
          const { nodeId: id, status, errorMessage } = event;
          if (status === 'done') completed.add(id);
          if (status === 'running') running.add(id);
          else running.delete(id);
          if (event.cached) cached.add(id);
          if (status === 'error') failed.add(id);
          const output = pending.get(id);
          pending.delete(id);
          const props: Partial<WorkflowNode> = { status, errorMessage };
          if (status !== 'done') props.outputData = '';
          else if (output != null) props.outputData = output;
          if (!event.cached) editor.store.mergeRemoteChanges(() =>
            editor.run(() => updateNodeProps(id, props), { history: 'ignore' }));
          const first = (approval ? getNodes() : nodes).find((node) => running.has(node.id));
          const activeLabel = first && (approval
            ? first.id === approval.proposal.answer.id ? '生成新回答' : '检索 ' + approval.proposal.search?.paper
            : nodeTitle(first));
          notice = { ...notice, completed: completed.size, cached: cached.size, failed: failed.size,
            activeId: first?.id, activeLabel };
          setRun(notice);
        } else {
          notice = {
            ...notice, status: event.status, message: event.error,
            completed: event.status === 'success' && approval ? notice.total : completed.size,
            focusId: event.failedNodeIds[0] ?? (event.status === 'success' || event.status === 'partial' ? approval?.proposal.answer.id : undefined),
            failed: event.failedNodeIds.length, blocked: event.blockedNodeIds.length,
          };
        }
      }
      if (notice.status === 'running') throw new Error('连接中断，未收到运行结束事件');
    } catch (error) {
      const message = error instanceof Error ? error.message : '运行失败';
      const focusId = error instanceof NodeSetupError ? error.nodeId : nodeId;
      notice = controller.signal.aborted
        ? { ...notice, status: 'cancelled' }
        : { ...notice, status: 'failed', failed: notice.declinedBeforeStart ? 0 : 1, message, focusId };
    } finally {
      if (timer) clearInterval(timer);
      if (started && active()) {
        try {
          // An approval advances the revision at append and again on completion.
          const graph = await loadGraph(workflowId, approval ? approval.proposal.revision + 2 : undefined);
          if (active()) {
            useWorkflowStore.setState({ revision: graph.workflow.revision });
            applyRecords(editor, graph.nodes, new Set(nodes.map((n) => n.id)));
            setConnections(graph.connections);
            if ((scope === 'plan' || completed.has(nodeId)) && nodes.some((n) => n.id === nodeId && n.type === 'planner')) {
              const generated = graph.nodes.filter((n) => JSON.parse(n.config || '{}')?._parentId === nodeId);
              fitWorkflow(editor, new Set([nodeId, ...generated.map((n) => n.id)]));
            }
          }
        } catch {
          notice = { ...notice, status: 'failed', message: '无法同步运行结果，请重新加载工作流' };
          started = false;
        }
      }
      current.current = null;
      if (active()) {
        setRun(notice);
        if (started && !approval) await flushActiveWorkflow().catch(() => { /* Save error shown by Canvas. */ });
      }
    }
  }, [editor, getNodes, updateNodeProps]);

  const cancelNode = useCallback(async () => {
    const run = current.current;
    if (!run) return;
    try {
      const res = await fetch('/api/execute/cancel', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId: run.workflowId, runId: run.runId }),
      });
      if (!res.ok || !(await res.json()).cancelled) run.controller.abort();
    } catch {
      run.controller.abort();
    }
  }, []);

  return { runNode, cancelNode };
}
