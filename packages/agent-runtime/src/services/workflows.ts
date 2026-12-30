import { and, eq, inArray } from "drizzle-orm";
import { connections, files, getDb, nodes, workflows } from "@researchflow/db";
import { currentReview } from "@researchflow/shared";
import { getStoredFilePath } from "./files";
import { workflowIsRunning } from "./run-state";
import { GraphSyncError } from "./graph-sync";

// Read the revision and all canvas records from the same database snapshot.
export function readWorkflowGraph(id: string) {
  return getDb().transaction(tx => {
    const workflow = tx.select().from(workflows).where(eq(workflows.id, id)).get();
    if (!workflow) return null;
    const records = tx.select().from(nodes).where(eq(nodes.workflowId, id)).all();
    const links = tx.select().from(connections).where(eq(connections.workflowId, id)).all();
    const byId = new Map(records.map(n => [n.id, n]));
    for (const record of records) {
      if (record.type !== "ask" || record.status !== "done") continue;
      const inputs = links.filter(e => e.targetNodeId === record.id).map(e => byId.get(e.sourceNodeId)!);
      if (!currentReview(record, inputs)) record.status = "stale";
    }
    return { workflow, nodes: records, connections: links };
  });
}

export function updateWorkflow(id: string, data: { name?: string; canvasState?: unknown; revision?: number }) {
  const db = getDb();
  const updates: Partial<typeof workflows.$inferInsert> = { updatedAt: Date.now(), name: data.name };
  const writesCanvas = data.canvasState !== undefined;
  if (writesCanvas) {
    if (workflowIsRunning(id)) throw new GraphSyncError("工作流运行中，请稍后再保存", 409);
    if (data.revision !== undefined) updates.revision = data.revision + 1;
    updates.canvasState = typeof data.canvasState === "string" ? data.canvasState : JSON.stringify(data.canvasState);
  }
  const updated = db.update(workflows).set(updates).where(and(eq(workflows.id, id),
    writesCanvas ? eq(workflows.revision, data.revision ?? 0) : undefined)).returning().get();
  if (!updated && writesCanvas && db.select({ id: workflows.id }).from(workflows).where(eq(workflows.id, id)).get()) {
    throw new GraphSyncError("画布已更新，请重新加载", 409);
  }
  return updated;
}

export async function deleteWorkflow(workflowId: string): Promise<boolean> {
  const db = await getDb();
  const [workflow] = await db
    .select({ id: workflows.id })
    .from(workflows)
    .where(eq(workflows.id, workflowId));
  if (!workflow) return false;

  const workflowNodes = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(eq(nodes.workflowId, workflowId));
  const nodeIds = workflowNodes.map((node) => node.id);
  const storedFiles = nodeIds.length === 0
    ? []
    : await db
        .select({ filePath: files.filePath })
        .from(files)
        .where(inArray(files.nodeId, nodeIds));

  if (workflowIsRunning(workflowId)) throw new GraphSyncError("工作流运行中，请先取消再删除", 409);
  db.transaction((transaction) => {
    transaction
      .delete(connections)
      .where(eq(connections.workflowId, workflowId))
      .run();
    if (nodeIds.length > 0) {
      transaction.delete(files).where(inArray(files.nodeId, nodeIds)).run();
      transaction.delete(nodes).where(inArray(nodes.id, nodeIds)).run();
    }
    transaction.delete(workflows).where(eq(workflows.id, workflowId)).run();
  });

  await Promise.all(
    storedFiles.map(({ filePath }) =>
      Bun.file(getStoredFilePath(filePath)).delete().catch(() => undefined),
    ),
  );
  return true;
}
