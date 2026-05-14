// In-memory SQLite for tests. Must be set before the db module is dynamically imported.
process.env.DATABASE_URL = ":memory:";

import { describe, it, expect, beforeAll } from "bun:test";
import { Hono } from "hono";
import { sql } from "drizzle-orm";

const { workflowsRouter } = await import("../src/routes/workflows");
const { getDb } = await import("@researchflow/db");

const app = new Hono().route("/api/workflows", workflowsRouter);

beforeAll(() => {
  const db = getDb();
  db.run(sql`CREATE TABLE workflows (
    id TEXT PRIMARY KEY,
    name TEXT DEFAULT 'Untitled Workflow',
    created_at INTEGER,
    updated_at INTEGER,
    canvas_state TEXT
  )`);
});

describe("workflows API (integration)", () => {
  it("creates, reads, updates, and deletes a workflow end-to-end", async () => {
    // CREATE
    const createRes = await app.request("/api/workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Integration Test WF" }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.name).toBe("Integration Test WF");
    expect(typeof created.id).toBe("string");
    expect(created.id.length).toBeGreaterThan(0);

    const { id } = created;

    // READ (single)
    const getRes = await app.request(`/api/workflows/${id}`);
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json();
    expect(fetched.id).toBe(id);
    expect(fetched.name).toBe("Integration Test WF");

    // LIST
    const listRes = await app.request("/api/workflows");
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((w: { id: string }) => w.id === id)).toBe(true);

    // UPDATE
    const updateRes = await app.request(`/api/workflows/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Renamed WF" }),
    });
    expect(updateRes.status).toBe(200);
    const updated = await updateRes.json();
    expect(updated.name).toBe("Renamed WF");

    // DELETE
    const deleteRes = await app.request(`/api/workflows/${id}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);

    // CONFIRM GONE
    const afterRes = await app.request(`/api/workflows/${id}`);
    expect(afterRes.status).toBe(404);
  });

  it("returns 404 for unknown id", async () => {
    const res = await app.request("/api/workflows/does-not-exist");
    expect(res.status).toBe(404);
  });

  it("returns 404 when updating an unknown id", async () => {
    const res = await app.request("/api/workflows/missing", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x" }),
    });
    expect(res.status).toBe(404);
  });
});
