import { Hono } from "hono";
import { eq, or } from "drizzle-orm";
import { join } from "path";
import { getDb, nodes, connections, files } from "@researchflow/db";
import {
  createNodeSchema,
  updateNodeSchema,
  deleteNodeSchema,
  batchSyncNodesSchema,
} from "@researchflow/shared";

export const nodesRouter = new Hono();

nodesRouter.post("/", async (c) => {
  try {
    const db = await getDb();
    const body = await c.req.json();
    const parsed = createNodeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      );
    }
    const { id, workflowId, type, positionX, positionY, config, inputData } =
      parsed.data;

    const existing = await db.select().from(nodes).where(eq(nodes.id, id));
    if (existing.length > 0) return c.json(existing[0]);

    const [created] = await db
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
      .returning();
    return c.json(created, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

nodesRouter.put("/", async (c) => {
  try {
    const db = await getDb();
    const body = await c.req.json();
    const parsed = updateNodeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      );
    }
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
    await db.update(nodes).set(setValues).where(eq(nodes.id, id));
    return c.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

nodesRouter.delete("/", async (c) => {
  try {
    const db = await getDb();
    const body = await c.req.json();
    const parsed = deleteNodeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      );
    }
    const { id } = parsed.data;

    // Delete associated physical files if any
    const associatedFiles = await db
      .select()
      .from(files)
      .where(eq(files.nodeId, id));
    for (const f of associatedFiles) {
      if (f.filePath) {
        const fullPath = join(process.cwd(), "uploads", f.filePath);
        const file = Bun.file(fullPath);
        if (await file.exists()) {
          await file.delete().catch((e) => {
            console.error(`Failed to delete physical file ${fullPath}:`, e);
          });
        }
      }
    }

    // Cascade delete files and connections
    await db.delete(files).where(eq(files.nodeId, id));
    await db
      .delete(connections)
      .where(
        or(eq(connections.sourceNodeId, id), eq(connections.targetNodeId, id)),
      );
    await db.delete(nodes).where(eq(nodes.id, id));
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

nodesRouter.post("/batch", async (c) => {
  try {
    const db = await getDb();
    const body = await c.req.json();
    const parsed = batchSyncNodesSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      );
    }
    const { workflowId, nodes: nodeData } = parsed.data;

    for (const n of nodeData) {
      const existing = await db
        .select({ id: nodes.id })
        .from(nodes)
        .where(eq(nodes.id, n.id));

      if (existing.length > 0) {
        const setValues: Record<string, unknown> = {};
        if (n.inputData !== undefined)
          setValues.inputData = JSON.stringify(n.inputData);
        if (n.config !== undefined) setValues.config = JSON.stringify(n.config);
        if (n.outputData !== undefined)
          setValues.outputData =
            typeof n.outputData === "string"
              ? n.outputData
              : JSON.stringify(n.outputData);
        if (n.status !== undefined) setValues.status = n.status;
        if (n.positionX !== undefined) setValues.positionX = n.positionX;
        if (n.positionY !== undefined) setValues.positionY = n.positionY;
        await db.update(nodes).set(setValues).where(eq(nodes.id, n.id));
      } else {
        await db.insert(nodes).values({
          id: n.id,
          workflowId,
          type: n.type,
          positionX: n.positionX ?? 0,
          positionY: n.positionY ?? 0,
          config: n.config ? JSON.stringify(n.config) : null,
          inputData:
            n.inputData !== undefined ? JSON.stringify(n.inputData) : null,
          outputData:
            n.outputData !== undefined
              ? typeof n.outputData === "string"
                ? n.outputData
                : JSON.stringify(n.outputData)
              : null,
          status: n.status ?? "idle",
        });
      }
    }
    return c.json({ ok: true, synced: nodeData.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});
