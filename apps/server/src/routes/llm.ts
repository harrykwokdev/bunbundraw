import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { testConnection, listModels, streamChat } from "@researchflow/llm";
import {
  streamRequestSchema,
  testConnectionSchema,
  listModelsSchema,
} from "@researchflow/shared";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { parseJsonBody } from "../http/json";

export const llmRouter = new Hono();

llmRouter.use("/test", rateLimitMiddleware(10, 60_000));
llmRouter.post("/test", async (c) => {
  try {
    const parsed = await parseJsonBody(c, testConnectionSchema);
    if (!parsed.ok) return parsed.response;
    await testConnection(parsed.data, c.req.raw.signal);
    return c.json({ ok: true });
  } catch (error) {
    return c.json({ ok: false, error: error instanceof Error ? error.message : "连接失败" }, 400);
  }
});

llmRouter.use("/models", rateLimitMiddleware(10, 60_000));
llmRouter.post("/models", async (c) => {
  const parsed = await parseJsonBody(c, listModelsSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const models = await listModels(parsed.data, c.req.raw.signal);
    return c.json({ models });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : "无法读取模型列表" }, 400);
  }
});

llmRouter.use("/stream", rateLimitMiddleware(10, 60_000));
llmRouter.post("/stream", async (c) => {
  const parsed = await parseJsonBody(c, streamRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { messages, provider } = parsed.data;

  return streamSSE(c, async (stream) => {
    try {
      for await (const chunk of streamChat({
        provider,
        messages,
        abortSignal: c.req.raw.signal,
      })) {
        await stream.writeSSE({ data: JSON.stringify({ text: chunk }) });
      }
      await stream.writeSSE({ data: "[DONE]" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await stream.writeSSE({ data: JSON.stringify({ error: message }) });
    }
  });
});
