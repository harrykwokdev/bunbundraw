interface RateEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateEntry>();

let lastCleanup = Date.now();
const CLEANUP_INTERVAL = 60_000;

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  for (const [key, entry] of store) {
    if (now >= entry.resetAt) {
      store.delete(key);
    }
  }
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; remaining: number } {
  cleanup();

  const now = Date.now();
  const entry = store.get(key);

  if (!entry || now >= entry.resetAt) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  if (entry.count >= limit) {
    return { allowed: false, remaining: 0 };
  }

  entry.count++;
  return { allowed: true, remaining: limit - entry.count };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

import type { MiddlewareHandler } from "hono";

export function rateLimitMiddleware(
  limit: number,
  windowMs: number,
): MiddlewareHandler {
  return async (c, next) => {
    const ip = getClientIp(c.req.raw);
    const rl = rateLimit(ip, limit, windowMs);
    if (!rl.allowed) {
      c.header("Retry-After", String(Math.ceil(windowMs / 1000)));
      return c.json({ error: "Rate limit exceeded" }, 429);
    }
    await next();
  };
}
