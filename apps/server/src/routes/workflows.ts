import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { getDb, workflows } from "@researchflow/db";
import { deleteWorkflow } from "@researchflow/agent-runtime";
import {
  createWorkflowSchema,
  updateWorkflowSchema,
} from "@researchflow/shared";
import { parseJsonBody } from "../http/json";

export const workflowsRouter = new Hono();

workflowsRouter.get("/", async (c) => {
  try {
    const db = await getDb();
    const all = await db
      .select({
        id: workflows.id,
        name: workflows.name,
        createdAt: workflows.createdAt,
        updatedAt: workflows.updatedAt,
      })
      .from(workflows)
      .orderBy(desc(workflows.updatedAt));
    return c.json(all);
  } catch (error) {
    console.error("[workflows] list failed:", error);
    return c.json({ error: "Failed to fetch workflows" }, 500);
  }
});

workflowsRouter.post("/", async (c) => {
  try {
    const db = await getDb();
    const parsed = await parseJsonBody(c, createWorkflowSchema);
    if (!parsed.ok) return parsed.response;
    const data = parsed.data;
    const now = Date.now();
    const id = crypto.randomUUID();

    const [created] = await db
      .insert(workflows)
      .values({
        id,
        name: data.name ?? "Untitled Workflow",
        canvasState: data.canvasState ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return c.json(created, 201);
  } catch {
    return c.json({ error: "Failed to create workflow" }, 500);
  }
});

workflowsRouter.get("/:id", async (c) => {
  try {
    const id = c.req.param("id");
    const db = await getDb();
    const [workflow] = await db
      .select()
      .from(workflows)
      .where(eq(workflows.id, id));
    if (!workflow) return c.json({ error: "Workflow not found" }, 404);
    return c.json(workflow);
  } catch {
    return c.json({ error: "Failed to fetch workflow" }, 500);
  }
});

workflowsRouter.put("/:id", async (c) => {
  try {
    const id = c.req.param("id");
    const db = await getDb();
    const parsed = await parseJsonBody(c, updateWorkflowSchema);
    if (!parsed.ok) return parsed.response;
    const data = parsed.data;
    const updates: Record<string, unknown> = { updatedAt: Date.now() };
    if (data.name !== undefined) updates.name = data.name;
    if (data.canvasState !== undefined) {
      updates.canvasState =
        typeof data.canvasState === "string"
          ? data.canvasState
          : JSON.stringify(data.canvasState);
    }
    const [updated] = await db
      .update(workflows)
      .set(updates)
      .where(eq(workflows.id, id))
      .returning();
    if (!updated) return c.json({ error: "Workflow not found" }, 404);
    return c.json(updated);
  } catch {
    return c.json({ error: "Failed to update workflow" }, 500);
  }
});

workflowsRouter.delete("/:id", async (c) => {
  try {
    const id = c.req.param("id");
    if (!(await deleteWorkflow(id))) {
      return c.json({ error: "Workflow not found" }, 404);
    }
    return c.json({ success: true });
  } catch {
    return c.json({ error: "Failed to delete workflow" }, 500);
  }
});
