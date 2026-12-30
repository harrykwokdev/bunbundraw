import { Hono } from "hono";
import { and, eq, or } from "drizzle-orm";
import { getDb, connections, nodes } from "@researchflow/db";
import { workflowIsRunning } from "@researchflow/agent-runtime";
import {
  createConnectionSchema,
  deleteConnectionSchema,
  getModule,
  canConnect,
} from "@researchflow/shared";
import { parseJsonBody } from "../http/json";

export const connectionsRouter = new Hono();

connectionsRouter.get("/", async (c) => {
  try {
    const db = await getDb();
    const workflowId = c.req.query("workflowId");
    if (workflowId) {
      const result = await db
        .select()
        .from(connections)
        .where(eq(connections.workflowId, workflowId));
      return c.json(result);
    }
    return c.json([]);
  } catch {
    return c.json({ error: "Failed to fetch connections" }, 500);
  }
});

connectionsRouter.post("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, createConnectionSchema);
    if (!parsed.ok) return parsed.response;
    const data = parsed.data;

    if (data.sourceNodeId === data.targetNodeId) {
      return c.json({ error: "Cannot connect to self" }, 400);
    }

    const sourceRows = await db
      .select()
      .from(nodes)
      .where(eq(nodes.id, data.sourceNodeId));
    const targetRows = await db
      .select()
      .from(nodes)
      .where(eq(nodes.id, data.targetNodeId));

    const sourceNode = sourceRows[0];
    const targetNode = targetRows[0];
    if (!sourceNode || !targetNode) {
      return c.json({ error: "Source or Target node not found" }, 404);
    }

    if (
      sourceNode.workflowId !== data.workflowId ||
      targetNode.workflowId !== data.workflowId
    ) {
      return c.json(
        { error: "Connection nodes must belong to the requested workflow" },
        400,
      );
    }

    try {
      const sourceMod = getModule(sourceNode.type);
      if (
        sourceMod.outputType === null ||
        !canConnect(sourceMod.outputType, targetNode.type)
      ) {
        return c.json({ error: "Incompatible connection types" }, 400);
      }
    } catch {
      return c.json({ error: "Invalid module type" }, 400);
    }

    const existing = await db
      .select()
      .from(connections)
      .where(orConnectionIdentity(data));
    if (existing.length > 0) return c.json(existing[0]);
    if (workflowIsRunning(data.workflowId)) return c.json({ error: "工作流运行中，请稍后再编辑" }, 409);

    const created = db
      .insert(connections)
      .values({
        id: data.id,
        workflowId: data.workflowId,
        sourceNodeId: data.sourceNodeId,
        sourcePort: data.sourcePort,
        targetNodeId: data.targetNodeId,
        targetPort: data.targetPort,
      })
      .returning().get();

    return c.json(created, 201);
  } catch (err) {
    console.error("[connections] POST error:", err);
    return c.json({ error: "Failed to create connection" }, 500);
  }
});

function orConnectionIdentity(data: {
  id: string;
  workflowId: string;
  sourceNodeId: string;
  sourcePort: string;
  targetNodeId: string;
  targetPort: string;
}) {
  return or(
    eq(connections.id, data.id),
    and(
      eq(connections.workflowId, data.workflowId),
      eq(connections.sourceNodeId, data.sourceNodeId),
      eq(connections.sourcePort, data.sourcePort),
      eq(connections.targetNodeId, data.targetNodeId),
      eq(connections.targetPort, data.targetPort),
    ),
  );
}

connectionsRouter.delete("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, deleteConnectionSchema);
    if (!parsed.ok) return parsed.response;
    const data = parsed.data;
    const owner = data.id ? db.select({ id: connections.workflowId }).from(connections)
      .where(eq(connections.id, data.id)).get()?.id : data.workflowId;
    if (owner && workflowIsRunning(owner)) return c.json({ error: "工作流运行中，请稍后再编辑" }, 409);
    if (data.id) {
      db.delete(connections).where(eq(connections.id, data.id)).run();
    } else if (data.workflowId) {
      db
        .delete(connections)
        .where(eq(connections.workflowId, data.workflowId)).run();
    }
    return c.json({ success: true });
  } catch {
    return c.json({ error: "Failed to delete connection" }, 500);
  }
});
