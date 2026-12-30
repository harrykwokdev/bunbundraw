import { and, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { connections, files, getDb, nodes, workflows } from "@researchflow/db";
import { canConnect, getModule, isGenerationLink, legacyPlanOwners, type SyncGraphInput } from "@researchflow/shared";
import { workflowIsRunning } from "./run-state";
import { expireWaiting } from "./rounds";
import { getStoredFilePath } from "./files";

export class GraphSyncError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400) {
    super(message);
    this.name = "GraphSyncError";
  }
}

export function validateGraph(input: {
  nodes: Array<{id: string; type: string}>;
  connections: SyncGraphInput["connections"];
}) {
  const nodeIds = input.nodes.map((node) => node.id);
  if (new Set(nodeIds).size !== nodeIds.length) {
    throw new GraphSyncError("工作流包含重复节点 ID");
  }

  const connectionIds = input.connections.map((connection) => connection.id);
  if (new Set(connectionIds).size !== connectionIds.length) {
    throw new GraphSyncError("工作流包含重复连线 ID");
  }

  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
  const edgeIdentities = new Set<string>();
  for (const node of input.nodes) {
    try {
      getModule(node.type);
    } catch {
      throw new GraphSyncError(`未知节点类型: ${node.type}`);
    }
  }

  for (const connection of input.connections) {
    const sourceNode = nodeById.get(connection.sourceNodeId);
    const targetNode = nodeById.get(connection.targetNodeId);
    if (!sourceNode || !targetNode) {
      throw new GraphSyncError("连线引用了不存在的节点");
    }
    if (sourceNode.id === targetNode.id) {
      throw new GraphSyncError("节点不能连接到自身");
    }

    const identity = [
      connection.sourceNodeId,
      connection.sourcePort,
      connection.targetNodeId,
      connection.targetPort,
    ].join("\u0000");
    if (edgeIdentities.has(identity)) {
      throw new GraphSyncError("工作流包含重复连线");
    }
    edgeIdentities.add(identity);

    const sourceModule = getModule(sourceNode.type);
    if (
      sourceModule.outputType === null ||
      !canConnect(sourceModule.outputType, targetNode.type)
    ) {
      throw new GraphSyncError(
        `不兼容的连线: ${sourceNode.type} → ${targetNode.type}`,
      );
    }
  }

  const downstream = new Map<string, string[]>();
  for (const connection of input.connections) {
    const targets = downstream.get(connection.sourceNodeId) ?? [];
    targets.push(connection.targetNodeId);
    downstream.set(connection.sourceNodeId, targets);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (nodeId: string) => {
    if (visiting.has(nodeId)) throw new GraphSyncError("工作流不能包含环形依赖");
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const targetId of downstream.get(nodeId) ?? []) visit(targetId);
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  for (const nodeId of nodeIds) visit(nodeId);

  return nodeIds;
}

export async function syncWorkflowGraph(input: SyncGraphInput) {
  const db = await getDb();
  const { workflowId, canvasState, nodes: nodeData } = input;
  const connectionData = input.connections.filter((edge) => !isGenerationLink(edge));
  const owners = legacyPlanOwners(nodeData, input.connections);
  const nodeIds = validateGraph({ nodes: nodeData, connections: connectionData });

  const [workflow] = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.id, workflowId));
  if (!workflow) throw new GraphSyncError("工作流不存在", 404);

  if (nodeIds.length > 0) {
    const existingNodes = await db
      .select({ id: nodes.id, workflowId: nodes.workflowId })
      .from(nodes)
      .where(inArray(nodes.id, nodeIds));
    const foreignNode = existingNodes.find((node) => node.workflowId !== workflowId);
    if (foreignNode) {
      throw new GraphSyncError(`节点 ID 已属于其他工作流: ${foreignNode.id}`, 409);
    }
  }

  const staleNodes = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(
      nodeIds.length === 0
        ? eq(nodes.workflowId, workflowId)
        : and(eq(nodes.workflowId, workflowId), notInArray(nodes.id, nodeIds)),
    );
  const staleNodeIds = staleNodes.map((node) => node.id);
  const staleFiles = staleNodeIds.length === 0
    ? []
    : await db
        .select({ filePath: files.filePath })
        .from(files)
        .where(inArray(files.nodeId, staleNodeIds));

  const nodeValues = nodeData.map((node) => ({
    id: node.id,
    workflowId,
    type: node.type,
    positionX: node.positionX,
    positionY: node.positionY,
    config: JSON.stringify({ ...owners.get(node.id), ...node.config }),
    inputData: JSON.stringify(node.inputData),
    outputData:
      node.outputData === undefined
        ? null
        : typeof node.outputData === "string"
          ? node.outputData
          : JSON.stringify(node.outputData),
    status: node.status ?? "idle",
    errorMessage: node.errorMessage ?? null,
  }));

  if (workflowIsRunning(workflowId)) throw new GraphSyncError("工作流运行中，请稍后再保存", 409);
  const revision = input.revision === undefined ? 0 : input.revision + 1;
  db.transaction((transaction) => {
    const saved = transaction
      .update(workflows)
      .set({ revision, canvasState: JSON.stringify(canvasState), updatedAt: Date.now() })
      .where(and(eq(workflows.id, workflowId), eq(workflows.revision, input.revision ?? 0)))
      .returning({ id: workflows.id }).get();
    if (!saved) throw new GraphSyncError("画布已更新，为保护新分支已停止保存。请重新加载工作流", 409);
    expireWaiting(transaction, workflowId);

    transaction.delete(connections).where(eq(connections.workflowId, workflowId)).run();

    if (staleNodeIds.length > 0) {
      transaction.delete(files).where(inArray(files.nodeId, staleNodeIds)).run();
      transaction
        .delete(connections)
        .where(
          or(
            inArray(connections.sourceNodeId, staleNodeIds),
            inArray(connections.targetNodeId, staleNodeIds),
          ),
        )
        .run();
      transaction.delete(nodes).where(inArray(nodes.id, staleNodeIds)).run();
    }

    for (let offset = 0; offset < nodeValues.length; offset += 50) {
      transaction
        .insert(nodes)
        .values(nodeValues.slice(offset, offset + 50))
        .onConflictDoUpdate({
          target: nodes.id,
          set: {
            type: sql`excluded.type`,
            positionX: sql`excluded.position_x`,
            positionY: sql`excluded.position_y`,
            config: sql`excluded.config`,
            inputData: sql`excluded.input_data`,
            outputData: sql`excluded.output_data`,
            status: sql`excluded.status`,
            errorMessage: sql`excluded.error_message`,
          },
        })
        .run();
    }

    for (let offset = 0; offset < connectionData.length; offset += 100) {
      transaction
        .insert(connections)
        .values(
          connectionData.slice(offset, offset + 100).map((connection) => ({
            ...connection,
            workflowId,
          })),
        )
        .run();
    }
  });

  await Promise.all(
    staleFiles.map(({ filePath }) =>
      Bun.file(getStoredFilePath(filePath)).delete().catch(() => undefined),
    ),
  );

  return {
    revision,
    syncedNodes: nodeData.length,
    syncedConnections: connectionData.length,
    deletedNodes: staleNodeIds.length,
  };
}
