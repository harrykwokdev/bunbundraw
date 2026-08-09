import type { Context } from "hono";
import type { ZodType } from "zod";

type JsonParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: Response };

export async function parseJsonBody<T>(
  context: Context,
  schema: ZodType<T>,
): Promise<JsonParseResult<T>> {
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return {
      ok: false,
      response: context.json({ error: "Invalid JSON body" }, 400),
    };
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: context.json(
        { error: "Invalid input", details: parsed.error.issues },
        400,
      ),
    };
  }

  return { ok: true, data: parsed.data };
}
