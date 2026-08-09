import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { streamChat } from "@researchflow/llm";
import {
  streamRequestSchema,
  testConnectionSchema,
} from "@researchflow/shared";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { parseJsonBody } from "../http/json";

export const llmRouter = new Hono();

llmRouter.use("/test", rateLimitMiddleware(10, 60_000));
llmRouter.post("/test", async (c) => {
  try {
    const parsed = await parseJsonBody(c, testConnectionSchema);
    if (!parsed.ok) return parsed.response;
    const { provider, baseUrl, apiKey, model } = parsed.data;

    let aiModel;
    if (provider === "anthropic") {
      aiModel = createAnthropic({ apiKey })(model);
    } else {
      aiModel = createOpenAI({ apiKey, baseURL: baseUrl || undefined }).chat(
        model,
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const result = streamText({
        model: aiModel,
        messages: [{ role: "user", content: 'Hi, reply with just "ok".' }],
        maxOutputTokens: 10,
        abortSignal: controller.signal,
      });

      let text = "";
      for await (const chunk of result.textStream) {
        text += chunk;
        if (text.length > 20) break;
      }
    } finally {
      clearTimeout(timeout);
    }

    return c.json({ ok: true });
  } catch (err: unknown) {
    const e = err as Record<string, unknown>;
    const msg = (e.message as string) || String(err);
    const status = Math.min((e.statusCode as number) || 500, 599);
    const responseBody = e.responseBody;
    return c.json(
      {
        ok: false,
        error: msg?.slice(0, 300),
        ...(responseBody
          ? {
              detail:
                typeof responseBody === "string"
                  ? responseBody.slice(0, 300)
                  : JSON.stringify(responseBody)?.slice(0, 300),
            }
          : {}),
      },
      status as 400 | 401 | 403 | 404 | 500,
    );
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
