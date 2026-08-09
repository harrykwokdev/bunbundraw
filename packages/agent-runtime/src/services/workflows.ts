import { eq, inArray } from "drizzle-orm";
import { connections, files, getDb, nodes, workflows } from "@researchflow/db";
import { getStoredFilePath } from "./files";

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
