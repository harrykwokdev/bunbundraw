import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, workflows, nodes, connections } from "@researchflow/db";

export const exportRouter = new Hono();
export const importRouter = new Hono();

exportRouter.get("/", async (c) => {
  try {
    const workflowId = c.req.query("workflowId");
    if (!workflowId) {
      return c.json({ error: "workflowId query parameter is required" }, 400);
    }

    const db = await getDb();
    const [workflow] = await db
      .select()
      .from(workflows)
      .where(eq(workflows.id, workflowId));
    if (!workflow) return c.json({ error: "Workflow not found" }, 404);

    const workflowNodes = await db
      .select()
      .from(nodes)
      .where(eq(nodes.workflowId, workflowId));
    const workflowConnections = await db
      .select()
      .from(connections)
      .where(eq(connections.workflowId, workflowId));

    return c.json({
      workflow,
      nodes: workflowNodes,
      connections: workflowConnections,
    });
  } catch {
    return c.json({ error: "Failed to export workflow" }, 500);
  }
});

const importSchema = z.object({
  workflow: z.object({
    name: z.string().optional(),
    canvasState: z.unknown().optional(),
  }),
  nodes: z
    .array(
      z.object({
        type: z.string(),
        positionX: z.number(),
        positionY: z.number(),
        config: z.unknown().optional(),
        inputData: z.unknown().optional(),
        outputData: z.unknown().optional(),
        status: z.string().optional(),
        errorMessage: z.string().nullable().optional(),
      }),
    )
    .optional(),
  connections: z
    .array(
      z.object({
        sourceNodeIndex: z.number(),
        sourcePort: z.string(),
        targetNodeIndex: z.number(),
        targetPort: z.string(),
      }),
    )
    .optional(),
});

importRouter.post("/", async (c) => {
  try {
    const db = await getDb();
    const body = await c.req.json();
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      );
    }
    const data = parsed.data;
    const now = Date.now();
    const workflowId = crypto.randomUUID();

    await db.insert(workflows).values({
      id: workflowId,
      name: data.workflow.name ?? "Imported Workflow",
      canvasState: data.workflow.canvasState
        ? JSON.stringify(data.workflow.canvasState)
        : null,
      createdAt: now,
      updatedAt: now,
    });

    const nodeIdMap = new Map<number, string>();
    if (data.nodes) {
      for (let i = 0; i < data.nodes.length; i++) {
        const node = data.nodes[i];
        const nodeId = crypto.randomUUID();
        nodeIdMap.set(i, nodeId);
        await db.insert(nodes).values({
          id: nodeId,
          workflowId,
          type: node.type,
          positionX: node.positionX,
          positionY: node.positionY,
          config: node.config ? JSON.stringify(node.config) : null,
          inputData: node.inputData ? JSON.stringify(node.inputData) : null,
          outputData: node.outputData ? JSON.stringify(node.outputData) : null,
          status: node.status ?? "idle",
          errorMessage: node.errorMessage ?? null,
        });
      }
    }

    if (data.connections) {
      for (const conn of data.connections) {
        const sourceNodeId = nodeIdMap.get(conn.sourceNodeIndex);
        const targetNodeId = nodeIdMap.get(conn.targetNodeIndex);
        if (!sourceNodeId || !targetNodeId) continue;
        await db.insert(connections).values({
          id: crypto.randomUUID(),
          workflowId,
          sourceNodeId,
          sourcePort: conn.sourcePort,
          targetNodeId,
          targetPort: conn.targetPort,
        });
      }
    }

    return c.json({ id: workflowId }, 201);
  } catch {
    return c.json({ error: "Failed to import workflow" }, 500);
  }
});
