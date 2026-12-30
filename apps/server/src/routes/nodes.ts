import { Hono } from "hono";
import { eq, or } from "drizzle-orm";
import { getDb, nodes, connections, files } from "@researchflow/db";
import {
  getStoredFilePath,
  GraphSyncError,
  syncWorkflowGraph,
  workflowIsRunning,
} from "@researchflow/agent-runtime";
import {
  createNodeSchema,
  updateNodeSchema,
  deleteNodeSchema,
  syncGraphSchema,
} from "@researchflow/shared";
import { parseJsonBody } from "../http/json";

export const nodesRouter = new Hono();

nodesRouter.post("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, createNodeSchema);
    if (!parsed.ok) return parsed.response;
    const { id, workflowId, type, positionX, positionY, config, inputData } =
      parsed.data;

    const existing = await db.select().from(nodes).where(eq(nodes.id, id));
    if (existing.length > 0) return c.json(existing[0]);
    if (workflowIsRunning(workflowId)) return c.json({ error: "工作流运行中，请稍后再编辑" }, 409);

    const created = db
      .insert(nodes)
      .values({
        id,
        workflowId,
        type,
        positionX: positionX ?? 0,
        positionY: positionY ?? 0,
        config: config ? JSON.stringify(config) : null,
        inputData: inputData ? JSON.stringify(inputData) : null,
        status: "idle",
      })
      .returning().get();
    return c.json(created, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

nodesRouter.put("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, updateNodeSchema);
    if (!parsed.ok) return parsed.response;
    const { id, ...updates } = parsed.data;
    const setValues: Record<string, unknown> = {};
    if ("positionX" in updates) setValues.positionX = updates.positionX;
    if ("positionY" in updates) setValues.positionY = updates.positionY;
    if ("config" in updates)
      setValues.config = updates.config ? JSON.stringify(updates.config) : null;
    if ("inputData" in updates)
      setValues.inputData = updates.inputData
        ? JSON.stringify(updates.inputData)
        : null;
    if ("outputData" in updates)
      setValues.outputData = updates.outputData
        ? JSON.stringify(updates.outputData)
        : null;
    if ("status" in updates) setValues.status = updates.status;
    if ("errorMessage" in updates) setValues.errorMessage = updates.errorMessage;
    if (Object.keys(setValues).length === 0) return c.json({ ok: true });
    const owner = db.select({ id: nodes.workflowId }).from(nodes).where(eq(nodes.id, id)).get();
    if (owner && workflowIsRunning(owner.id)) return c.json({ error: "工作流运行中，请稍后再编辑" }, 409);
    db.update(nodes).set(setValues).where(eq(nodes.id, id)).run();
    return c.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

nodesRouter.delete("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, deleteNodeSchema);
    if (!parsed.ok) return parsed.response;
    const { id } = parsed.data;

    const owner = db.select({ id: nodes.workflowId }).from(nodes).where(eq(nodes.id, id)).get();
    if (owner && workflowIsRunning(owner.id)) return c.json({ error: "工作流运行中，请稍后再编辑" }, 409);
    const associatedFiles = db.select().from(files).where(eq(files.nodeId, id)).all();
    db.transaction(tx => {
      tx.delete(files).where(eq(files.nodeId, id)).run();
      tx.delete(connections).where(or(eq(connections.sourceNodeId, id), eq(connections.targetNodeId, id))).run();
      tx.delete(nodes).where(eq(nodes.id, id)).run();
    });
    for (const f of associatedFiles) {
      if (f.filePath) {
        const fullPath = getStoredFilePath(f.filePath);
        const file = Bun.file(fullPath);
        if (await file.exists()) {
          await file.delete().catch((e) => {
            console.error(`Failed to delete physical file ${fullPath}:`, e);
          });
        }
      }
    }

    return c.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

nodesRouter.get("/:workflowId", async (c) => {
  try {
    const workflowId = c.req.param("workflowId");
    const db = await getDb();
    const result = await db
      .select()
      .from(nodes)
      .where(eq(nodes.workflowId, workflowId));
    return c.json(result);
  } catch {
    return c.json({ error: "Failed to fetch nodes" }, 500);
  }
});

nodesRouter.post("/sync", async (c) => {
  try {
    const parsed = await parseJsonBody(c, syncGraphSchema);
    if (!parsed.ok) return parsed.response;
    const result = await syncWorkflowGraph(parsed.data);
    return c.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof GraphSyncError) {
      return c.json({ error: message }, err.status);
    }
    console.error("[nodes] graph sync failed:", err);
    return c.json({ error: message }, 500);
  }
});
