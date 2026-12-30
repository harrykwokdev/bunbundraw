import { eq, inArray } from "drizzle-orm";
import { getDb, nodes, connections } from "@researchflow/db";
import { executionGraph, hasResult, type ExecuteRequest, type NodeEvent, type NodeStatus, type RunSummary, type RunScope } from "@researchflow/shared";
import { withWorkflowRun } from "./services/run-state";
import { getNodeExecutor } from "./registry";
import type {
  NodeConfig, LLMSettings, CreatedChildNode, CreatedChildConnection,
  ExecutionResult, NodeContext,
} from "./contracts";

export type { CreatedChildNode, CreatedChildConnection, ExecutionResult } from "./contracts";

export class RunCancelledError extends DOMException {
  constructor(readonly summary: RunSummary) {
    super("执行已取消", "AbortError");
  }
}

interface RunOptions {
  scope?: RunScope;
  runId?: string;
  modelsByNode?: ExecuteRequest["modelsByNode"];
  onNode?: (event: NodeEvent) => void;
}

function executionConfig(config: NodeConfig, ctx: NodeContext) {
  const settings = Object.values(ctx.slotLlmSettings ?? {});
  if (!settings.length && ctx.llm) settings.push(ctx.llm);
  const meta = { ...config };
  for (const key of ["_currentSlot", "_baseUrl", "_model", "_provider"]) delete meta[key];
  if (settings.length) {
    meta._provider = [...new Set(settings.map((s) => s.provider ?? "openai"))].join(" / ");
    meta._model = [...new Set(settings.map((s) => s.model))].join(" / ");
  }
  return meta;
}

export async function executeFromNode(
  workflowId: string,
  startNodeId: string,
  llm?: LLMSettings,
  slotLlmSettings?: Record<number, LLMSettings>,
  onStreamChunk?: (nodeId: string, accumulated: string) => void,
  customPrompts?: Record<string, string>,
  abortSignal?: AbortSignal,
  options: RunOptions = {},
): Promise<ExecutionResult> {
  return withWorkflowRun(workflowId, options.runId, (signal) => runGraph(workflowId, startNodeId, {
    ...options, llm, slotLlmSettings, onStreamChunk, customPrompts,
    signal: abortSignal ? AbortSignal.any([abortSignal, signal]) : signal,
  }));
}

async function runGraph(
  workflowId: string, startNodeId: string,
  options: RunOptions & Pick<NodeContext, "llm" | "slotLlmSettings" | "customPrompts" | "signal"> & {
    onStreamChunk?: (nodeId: string, text: string) => void;
  },
): Promise<ExecutionResult> {
  const db = getDb();
  const allNodes = db.select().from(nodes).where(eq(nodes.workflowId, workflowId)).all();
  const links = db.select().from(connections).where(eq(connections.workflowId, workflowId)).all();
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  if (!nodeMap.has(startNodeId)) throw new Error(`起始节点不存在或不属于当前工作流: ${startNodeId}`);

  const { order, upstream, outputs, downstream, reused, missing } =
    executionGraph(startNodeId, links, options.scope, allNodes);
  if (missing.size) throw new Error("部分上游材料尚未就绪，请先运行相应节点");
  const { signal, onNode, modelsByNode } = options;
  const completed = new Map<string, string>();
  const failed = new Map<string, string>();
  const blocked = new Set<string>();
  const progress = () => ({
    completedNodeIds: [...completed.keys()], failedNodeIds: [...failed.keys()], blockedNodeIds: [...blocked],
  });
  const createdChildNodes: CreatedChildNode[] = [];
  const createdChildConnections: CreatedChildConnection[] = [];
  const layers: string[][] = [];
  const depth = new Map<string, number>();
  for (const id of order) {
    const node = nodeMap.get(id);
    if (!node) throw new Error(`找不到工作流节点: ${id}`);
    const level = reused.has(id) ? 0 : Math.max(0, ...(upstream.get(id) ?? []).map((up) => depth.get(up)! + 1));
    depth.set(id, level);
    (layers[level] ??= []).push(id);
    const cached = (options.scope ?? "branch") === "branch" && id !== startNodeId &&
      getNodeExecutor(node.type).reuseOutput && hasResult(node);
    if (cached || reused.has(id)) {
      completed.set(id, node.outputData!);
      onNode?.({ type: "node", nodeId: id, status: "done", cached: true });
    }
  }

  const pending = new Set(order.filter((id) => !completed.has(id)));
  // Keep prior outputs readable, but prevent their reuse after a dependency
  // changes outside the selected execution scope.
  const scheduled = new Set(order);
  function markDependents(id: string) {
    const affected = new Set([id]);
    for (const source of affected) {
      for (const next of downstream.get(source) ?? []) {
        if (!scheduled.has(next)) affected.add(next);
      }
    }
    affected.delete(id);
    const stale = [...affected].filter((child) => nodeMap.get(child)?.status === "done");
    if (stale.length) db.update(nodes).set({ status: "stale" }).where(inArray(nodes.id, stale)).run();
  }
  function setStatus(ids: string[], status: NodeStatus, errorMessage?: string) {
    if (!ids.length) return;
    if (status === "cancelled" || status === "error") {
      for (const id of ids) if (nodeMap.get(id)?.outputData) markDependents(id);
    }
    db.update(nodes).set({ status, errorMessage: errorMessage ?? null, outputData: null })
      .where(inArray(nodes.id, ids)).run();
    for (const nodeId of ids) onNode?.({ type: "node", nodeId, status, errorMessage });
  }
  function checkCancellation() {
    if (!signal?.aborted) return;
    setStatus([...pending], "cancelled");
    throw new RunCancelledError({ status: "cancelled", ...progress() });
  }

  setStatus([...pending], "queued");
  for (const layer of layers) {
    checkCancellation();
    const ready: string[] = [];
    for (const id of layer) {
      if (!pending.has(id)) continue;
      if ((upstream.get(id) ?? []).some((up) => failed.has(up) || blocked.has(up))) {
        blocked.add(id);
        pending.delete(id);
        setStatus([id], "error", "上游节点执行失败");
      } else {
        ready.push(id);
      }
    }
    setStatus(ready, "running");
    await Promise.all(ready.map(async (id) => {
      const node = nodeMap.get(id)!;
      try {
        const config: NodeConfig = JSON.parse(node.config || "{}");
        const executor = getNodeExecutor(node.type);
        // New callers bind credentials to node IDs. Never borrow another node's
        // settings when a binding is missing. Retain the single-model API for older clients.
        const binding = modelsByNode?.[id];
        const ctx: NodeContext = {
          node, config, signal,
          upstreamOutputs: (upstream.get(id) ?? []).map((up) => ({
            nodeId: up, nodeType: nodeMap.get(up)!.type, data: completed.get(up)!,
          })),
          llm: executor.requiresLLM ? (modelsByNode ? binding?.llm : options.llm) : undefined,
          slotLlmSettings: config.ideaSlots?.length
            ? (modelsByNode ? binding?.slots : options.slotLlmSettings) : undefined,
          customPrompts: options.customPrompts,
          onChunk: (text) => options.onStreamChunk?.(id, text),
          emitStatus: async (status, extra) => {
            db.update(nodes).set({ status, ...extra }).where(eq(nodes.id, id)).run();
            onNode?.({ type: "node", nodeId: id, status });
          },
        };
        signal?.throwIfAborted();
        const result = await executor.execute(ctx);
        signal?.throwIfAborted();
        const meta = executionConfig(config, ctx);
        db.update(nodes).set({
          status: "done", outputData: result.output, config: JSON.stringify(meta), errorMessage: null,
        }).where(eq(nodes.id, id)).run();
        pending.delete(id);
        completed.set(id, result.output);
        if (node.outputData !== result.output) markDependents(id);
        createdChildNodes.push(...result.createdChildNodes ?? []);
        createdChildConnections.push(...result.createdChildConnections ?? []);
        onNode?.({ type: "node", nodeId: id, status: "done", model: meta._model as string | undefined });
      } catch (err) {
        if (signal?.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        pending.delete(id);
        failed.set(id, message);
        setStatus([id], "error", message);
      }
    }));
    checkCancellation();
  }

  // A successful input alone doesn't turn a failed single-output run into a partial success.
  const status = failed.size === 0 ? "success"
    : outputs.some((id) => completed.has(id)) ? "partial" : "failed";
  return {
    status, completed, ...progress(),
    error: failed.values().next().value,
    createdChildNodes, createdChildConnections,
  };
}
