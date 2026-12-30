FROM oven/bun:1-alpine AS base

# ---- deps: install all workspace deps ----
FROM base AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/web/package.json ./apps/web/
COPY apps/server/package.json ./apps/server/
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY packages/llm/package.json ./packages/llm/
COPY packages/prompts/package.json ./packages/prompts/
COPY packages/agent-runtime/package.json ./packages/agent-runtime/
# Skip native install hooks for the development-only Drizzle CLI driver.
# The server runs migrations directly through bun:sqlite.
RUN bun install --frozen-lockfile --ignore-scripts

# ---- builder: Vite-build the SPA ----
FROM deps AS builder
COPY . .
RUN bun run build

# ---- runner: single Bun process serves API + static SPA on :3001 ----
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 webuser

# Hono server source + workspace packages (bun runs TS natively, no build step)
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
RUN mkdir -p /app/data /app/uploads && chown -R webuser:nodejs /app/data /app/uploads

USER webuser
EXPOSE 3001

CMD ["bun", "apps/server/src/index.ts"]
