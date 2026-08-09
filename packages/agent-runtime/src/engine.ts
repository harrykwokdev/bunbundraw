import { and, eq, inArray } from "drizzle-orm";
import { getDb, nodes, connections } from "@researchflow/db";
import { getNodeExecutor, isDataNodeType } from "./registry";
import type {
  NodeConfig,
  LLMSettings,
  UpstreamOutput,
  CreatedChildNode,
  CreatedChildConnection,
  ExecutionResult,
  NodeContext,
} from "./contracts";

export type {
  CreatedChildNode,
  CreatedChildConnection,
  ExecutionResult,
} from "./contracts";

async function updateNodeStatus(
  nodeId: string,
  status: string,
  extra?: Record<string, unknown>,
) {
  const db = await getDb();
  await db
    .update(nodes)
    .set({ status, ...extra })
    .where(eq(nodes.id, nodeId));
}

export async function executeFromNode(
  workflowId: string,
  startNodeId: string,
  llm?: LLMSettings,
  slotLlmSettings?: Record<number, LLMSettings>,
  onStreamChunk?: (nodeId: string, accumulated: string) => void,
  customPrompts?: Record<string, string>,
  abortSignal?: AbortSignal,
): Promise<ExecutionResult> {
  const db = await getDb();

  const allNodes = await db
    .select()
    .from(nodes)
    .where(eq(nodes.workflowId, workflowId));

  const allConnections = await db
    .select()
    .from(connections)
    .where(eq(connections.workflowId, workflowId));

  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));

  if (!nodeMap.has(startNodeId)) {
    throw new Error(`起始节点不存在或不属于当前工作流: ${startNodeId}`);
  }

  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();
  for (const conn of allConnections) {
    const up = upstream.get(conn.targetNodeId) ?? [];
    up.push(conn.sourceNodeId);
    upstream.set(conn.targetNodeId, up);

    const down = downstream.get(conn.sourceNodeId) ?? [];
    down.push(conn.targetNodeId);
    downstream.set(conn.sourceNodeId, down);
  }

  // Execution scope = the selected node and its descendants, plus every
  // upstream dependency required by those descendants. This deliberately
  // excludes unrelated sibling branches that merely share an ancestor.
  const discovered = new Set<string>();
  const descendantQueue = [startNodeId];
  while (descendantQueue.length > 0) {
    const nodeId = descendantQueue.pop()!;
    if (discovered.has(nodeId)) continue;
    discovered.add(nodeId);
    for (const downId of downstream.get(nodeId) ?? []) {
      if (!discovered.has(downId)) descendantQueue.push(downId);
    }
  }

  const dependencyQueue = [...discovered];
  while (dependencyQueue.length > 0) {
    const nodeId = dependencyQueue.pop()!;
    for (const upId of upstream.get(nodeId) ?? []) {
      if (discovered.has(upId)) continue;
      discovered.add(upId);
      dependencyQueue.push(upId);
    }
  }

  // Topological sort with cycle detection
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];

  function visit(nodeId: string) {
    if (visited.has(nodeId)) return;
    if (visiting.has(nodeId)) {
      throw new Error(
        `检测到工作流连线存在环状依赖 (Cycle Detected)，涉及节点: ${nodeId}`,
      );
    }
    visiting.add(nodeId);
    for (const upId of upstream.get(nodeId) ?? []) {
      if (discovered.has(upId)) visit(upId);
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
    order.push(nodeId);
  }
  for (const nodeId of discovered) visit(nodeId);

  const completed = new Map<string, string>();
  const failed = new Set<string>();
  const createdChildNodes: CreatedChildNode[] = [];
  const createdChildConnections: CreatedChildConnection[] = [];

  // Phase 1: short-circuit data nodes that already have data,
  // queue function nodes that need running.
  const queuedNodeIds: string[] = [];
  for (const nodeId of order) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;

    if (isDataNodeType(node.type)) {
      const data = node.outputData || node.inputData;
      if (data && nodeId !== startNodeId && node.type !== "pdf-input") {
        completed.set(nodeId, data);
      }
      continue;
    }
    queuedNodeIds.push(nodeId);
  }
  if (queuedNodeIds.length > 0) {
    await db
      .update(nodes)
      .set({ status: "queued" })
      .where(inArray(nodes.id, queuedNodeIds));
  }

  // Phase 2: depth-based layer scheduling (BFS-like waves)
  const depth = new Map<string, number>();
  for (const nodeId of order) {
    const upIds = upstream.get(nodeId) ?? [];
    const maxUpDepth =
      upIds.length === 0
        ? -1
        : Math.max(...upIds.map((id) => depth.get(id) ?? 0));
    depth.set(nodeId, maxUpDepth + 1);
  }

  const layers = new Map<number, string[]>();
  for (const nodeId of order) {
    const d = depth.get(nodeId) ?? 0;
    const layer = layers.get(d) ?? [];
    layer.push(nodeId);
    layers.set(d, layer);
  }

  const sortedLayers = [...layers.entries()].sort((a, b) => a[0] - b[0]);

  const cancelPendingNodes = async () => {
    if (queuedNodeIds.length === 0) return;
    await db
      .update(nodes)
      .set({ status: "cancelled", errorMessage: null })
      .where(
        and(
          inArray(nodes.id, queuedNodeIds),
          inArray(nodes.status, ["queued", "running"]),
        ),
      );
  };

  for (const [, layerNodeIds] of sortedLayers) {
    if (abortSignal?.aborted) {
      await cancelPendingNodes();
      throw new Error("执行已取消");
    }

    const ready: string[] = [];
    const blockedNodeIds: string[] = [];
    for (const nodeId of layerNodeIds) {
      const upIds = upstream.get(nodeId) ?? [];
      if (upIds.some((id) => failed.has(id))) {
        failed.add(nodeId);
        const node = nodeMap.get(nodeId);
        if (node && !isDataNodeType(node.type)) {
          blockedNodeIds.push(nodeId);
        }
      } else if (completed.has(nodeId)) {
        continue;
      } else {
        ready.push(nodeId);
      }
    }
    if (blockedNodeIds.length > 0) {
      await db
        .update(nodes)
        .set({ status: "error", errorMessage: "上游节点执行失败" })
        .where(inArray(nodes.id, blockedNodeIds));
    }

    if (ready.length === 0) continue;

    const runningNodeIds = ready.filter((nodeId) => {
      const node = nodeMap.get(nodeId);
      return node && !isDataNodeType(node.type);
    });
    if (runningNodeIds.length > 0) {
      await db
        .update(nodes)
        .set({ status: "running", errorMessage: null })
        .where(inArray(nodes.id, runningNodeIds));
    }

    const results = await Promise.allSettled(
      ready.map(async (nodeId) => {
        const node = nodeMap.get(nodeId)!;
        const config: NodeConfig = node.config ? JSON.parse(node.config) : {};

        const upIds = upstream.get(nodeId) ?? [];
        const upstreamOutputs: UpstreamOutput[] = [];
        for (const upId of upIds) {
          const output = completed.get(upId);
          if (output !== undefined) {
            upstreamOutputs.push({
              nodeId: upId,
              nodeType: nodeMap.get(upId)?.type ?? "unknown",
              data: output,
            });
          }
        }

        const executor = getNodeExecutor(node.type);

        const ctx: NodeContext = {
          node,
          config,
          upstreamOutputs,
          llm,
          slotLlmSettings,
          customPrompts,
          signal: abortSignal,
          onChunk: (text) => onStreamChunk?.(nodeId, text),
          emitStatus: async (status, extra) => {
            await updateNodeStatus(nodeId, status, extra);
          },
        };

        try {
          const result = await executor.execute(ctx);

          const meta: Record<string, unknown> =
            executor.category === "function"
              ? {
                  ...(typeof config === "object" && config ? config : {}),
                  _provider: llm?.provider || "openai",
                  _model: llm?.model || "",
                  _baseUrl: llm?.baseUrl || "",
                }
              : config;

          await updateNodeStatus(nodeId, "done", {
            outputData: result.output,
            config: JSON.stringify(meta),
          });

          if (result.createdChildNodes?.length) {
            createdChildNodes.push(...result.createdChildNodes);
          }
          if (result.createdChildConnections?.length) {
            createdChildConnections.push(...result.createdChildConnections);
          }

          return result.output;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (abortSignal?.aborted) {
            await updateNodeStatus(nodeId, "cancelled", { errorMessage: null });
          } else {
            await updateNodeStatus(nodeId, "error", { errorMessage: message });
          }
          throw err;
        }
      }),
    );

    for (let i = 0; i < ready.length; i++) {
      const nodeId = ready[i];
      const r = results[i];
      if (r.status === "fulfilled") {
        completed.set(nodeId, r.value);
      } else {
        failed.add(nodeId);
      }
    }

    if (abortSignal?.aborted) {
      await cancelPendingNodes();
      throw new Error("执行已取消");
    }
  }

  return { completed, createdChildNodes, createdChildConnections };
}
