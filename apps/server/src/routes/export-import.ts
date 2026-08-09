import { Hono } from "hono";
import { exportWorkflow, importWorkflow } from "@researchflow/agent-runtime";
import { importWorkflowSchema } from "@researchflow/shared";
import { parseJsonBody } from "../http/json";

export const exportRouter = new Hono();
export const importRouter = new Hono();

exportRouter.get("/", async (c) => {
  try {
    const workflowId = c.req.query("workflowId");
    if (!workflowId) {
      return c.json({ error: "workflowId query parameter is required" }, 400);
    }

    const exported = await exportWorkflow(workflowId);
    if (!exported) return c.json({ error: "Workflow not found" }, 404);
    return c.json(exported);
  } catch {
    return c.json({ error: "Failed to export workflow" }, 500);
  }
});

importRouter.post("/", async (c) => {
  try {
    const parsed = await parseJsonBody(c, importWorkflowSchema);
    if (!parsed.ok) return parsed.response;
    const workflowId = await importWorkflow(parsed.data);
    return c.json({ id: workflowId }, 201);
  } catch {
    return c.json({ error: "Failed to import workflow" }, 500);
  }
});
