import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { cancelRun, executeFromNode, RunCancelledError } from "@researchflow/agent-runtime";
import { cancelRunSchema, executeRequestSchema, type RunSummary } from "@researchflow/shared";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { parseJsonBody } from "../http/json";

export const executeRouter = new Hono();

executeRouter.post("/cancel", async (c) => {
  const parsed = await parseJsonBody(c, cancelRunSchema);
  if (!parsed.ok) return parsed.response;
  return c.json({ cancelled: cancelRun(parsed.data.workflowId, parsed.data.runId) });
});

executeRouter.post("/", rateLimitMiddleware(10, 60_000), async (c) => {
  const parsed = await parseJsonBody(c, executeRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { workflowId, nodeId, runId, llmSettings, slotLlmSettings, customPrompts, modelsByNode } = parsed.data;

  return streamSSE(c, async (stream) => {
    const controller = new AbortController();
    stream.onAbort(() => controller.abort());
    const signal = AbortSignal.any([c.req.raw.signal, controller.signal]);
    const send = (event: unknown) => stream.writeSSE({ data: JSON.stringify(event) });
    try {
      const { completed: _outputs, ...summary } = await executeFromNode(
        workflowId, nodeId, llmSettings, slotLlmSettings,
        (id, text) => void send({ type: "chunk", nodeId: id, text }),
        customPrompts, signal, { runId, scope: parsed.data.scope, modelsByNode, onNode: (event) => void send(event) },
      );
      const type = summary.status === "success" ? "done" : summary.status === "partial" ? "partial" : "error";
      await send({ type, ...summary });
    } catch (err) {
      const cancelled = signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      const failure: RunSummary = err instanceof RunCancelledError ? err.summary : {
        status: cancelled ? "cancelled" : "failed",
        error: err instanceof Error ? err.message : String(err),
        completedNodeIds: [], failedNodeIds: [], blockedNodeIds: [],
      };
      await send({ type: cancelled ? "cancelled" : "error", ...failure });
    } finally {
      await stream.writeSSE({ data: "[DONE]" });
    }
  });
});
