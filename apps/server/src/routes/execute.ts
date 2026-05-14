import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { executeFromNode } from "@researchflow/agent-runtime";
import { executeRequestSchema } from "@researchflow/shared";
import { rateLimitMiddleware } from "../middleware/rate-limit";

export const executeRouter = new Hono();

executeRouter.use("*", rateLimitMiddleware(10, 60_000));

executeRouter.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ error: "Invalid JSON body" }, 400);

  const parsed = executeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: "Invalid input",
        details: parsed.error.issues.map((i) => i.message).join(", "),
      },
      400,
    );
  }
  const { workflowId, nodeId, llmSettings, slotLlmSettings, customPrompts } =
    parsed.data;

  return streamSSE(c, async (stream) => {
    try {
      const onStreamChunk = (nid: string, text: string) =>
        stream.writeSSE({
          data: JSON.stringify({ type: "chunk", nodeId: nid, text }),
        });

      const result = await executeFromNode(
        workflowId,
        nodeId,
        llmSettings,
        slotLlmSettings as
          | Record<
              number,
              {
                provider?: string;
                apiKey?: string;
                model?: string;
                baseUrl?: string;
              }
            >
          | undefined,
        onStreamChunk,
        customPrompts as Record<string, string> | undefined,
        c.req.raw.signal,
      );

      await stream.writeSSE({
        data: JSON.stringify({
          type: "done",
          createdChildNodes: result.createdChildNodes,
          createdChildConnections: result.createdChildConnections,
        }),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await stream.writeSSE({
        data: JSON.stringify({ type: "error", error: message }),
      });
    } finally {
      await stream.writeSSE({ data: "[DONE]" });
    }
  });
});
