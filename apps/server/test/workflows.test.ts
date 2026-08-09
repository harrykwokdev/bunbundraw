// In-memory SQLite for tests. Must be set before the db module is dynamically imported.
process.env.DATABASE_URL = ":memory:";
process.env.UPLOAD_DIR = `${process.env.RUNNER_TEMP ?? "/tmp"}/researchflow-upload-tests-${process.pid}`;

import { describe, it, expect, beforeAll } from "bun:test";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";

const { workflowsRouter } = await import("../src/routes/workflows");
const { connectionsRouter } = await import("../src/routes/connections");
const { nodesRouter } = await import("../src/routes/nodes");
const { exportRouter, importRouter } = await import("../src/routes/export-import");
const { uploadRouter } = await import("../src/routes/upload");
const { executeFromNode } = await import("@researchflow/agent-runtime");
const { connections, getDb, nodes, workflows } = await import("@researchflow/db");

const app = new Hono()
  .route("/api/workflows", workflowsRouter)
  .route("/api/connections", connectionsRouter)
  .route("/api/nodes", nodesRouter)
  .route("/api/export", exportRouter)
  .route("/api/import", importRouter)
  .route("/api/upload", uploadRouter);

beforeAll(() => {
  const db = getDb();
  db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-a', 'A'), ('wf-b', 'B')`);
  db.run(sql`INSERT INTO nodes (
    id, workflow_id, type, position_x, position_y, status
  ) VALUES
    ('source-a', 'wf-a', 'text-input', 0, 0, 'idle'),
    ('target-a', 'wf-a', 'analyze', 100, 0, 'idle'),
    ('target-b', 'wf-b', 'analyze', 100, 0, 'idle')`);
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

  it("returns a consistent 400 response for malformed JSON", async () => {
    const response = await app.request("/api/workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
  });
});

describe("workflow graph integrity", () => {
  it("creates a connection when both nodes belong to the workflow", async () => {
    const response = await app.request("/api/connections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "connection-valid",
        workflowId: "wf-a",
        sourceNodeId: "source-a",
        sourcePort: "output",
        targetNodeId: "target-a",
        targetPort: "input",
      }),
    });

    expect(response.status).toBe(201);

    const duplicateResponse = await app.request("/api/connections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "connection-same-edge-new-id",
        workflowId: "wf-a",
        sourceNodeId: "source-a",
        sourcePort: "output",
        targetNodeId: "target-a",
        targetPort: "input",
      }),
    });
    expect(duplicateResponse.status).toBe(200);
    expect((await duplicateResponse.json()).id).toBe("connection-valid");
  });

  it("rejects connections whose nodes cross workflow boundaries", async () => {
    const response = await app.request("/api/connections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "connection-cross-workflow",
        workflowId: "wf-a",
        sourceNodeId: "source-a",
        sourcePort: "output",
        targetNodeId: "target-b",
        targetPort: "input",
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Connection nodes must belong to the requested workflow",
    });
  });

  it("rejects an execution start node outside the requested workflow", async () => {
    await expect(executeFromNode("wf-a", "target-b")).rejects.toThrow(
      "起始节点不存在或不属于当前工作流: target-b",
    );
  });
});

describe("agent runtime scheduler", () => {
  it("rejects cyclic workflows before executing any node", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-cycle', 'Cycle')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, status
    ) VALUES
      ('cycle-a', 'wf-cycle', 'analyze', 0, 0, 'idle'),
      ('cycle-b', 'wf-cycle', 'summarize', 100, 0, 'idle')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES
      ('cycle-ab', 'wf-cycle', 'cycle-a', 'output', 'cycle-b', 'input'),
      ('cycle-ba', 'wf-cycle', 'cycle-b', 'output', 'cycle-a', 'input')`);

    await expect(executeFromNode("wf-cycle", "cycle-a")).rejects.toThrow(
      "Cycle Detected",
    );
  });

  it("executes sibling nodes in one layer before their shared downstream", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-parallel', 'Parallel')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, status
    ) VALUES
      ('search-a', 'wf-parallel', 'library-search', 0, 0, '{"query":"alpha"}', 'idle'),
      ('search-b', 'wf-parallel', 'library-search', 0, 100, '{"query":"beta"}', 'idle'),
      ('save-both', 'wf-parallel', 'library-save', 200, 50, '{}', 'idle')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES
      ('parallel-a', 'wf-parallel', 'search-a', 'output', 'save-both', 'input'),
      ('parallel-b', 'wf-parallel', 'search-b', 'output', 'save-both', 'input')`);

    const result = await executeFromNode("wf-parallel", "save-both");

    expect(result.completed.has("search-a")).toBe(true);
    expect(result.completed.has("search-b")).toBe(true);
    expect(result.completed.get("save-both")).toContain("共保存 2 条记录");
  });

  it("marks downstream nodes as failed when an upstream executor fails", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-failure', 'Failure')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, status
    ) VALUES
      ('bad-search', 'wf-failure', 'library-search', 0, 0, '{}', 'idle'),
      ('blocked-save', 'wf-failure', 'library-save', 200, 0, '{}', 'idle')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES ('failure-edge', 'wf-failure', 'bad-search', 'output', 'blocked-save', 'input')`);

    const result = await executeFromNode("wf-failure", "blocked-save");
    const [blocked] = await db
      .select()
      .from(nodes)
      .where(eq(nodes.id, "blocked-save"));

    expect(result.completed.size).toBe(0);
    expect(blocked.status).toBe("error");
    expect(blocked.errorMessage).toBe("上游节点执行失败");
  });

  it("honors a cancellation signal before starting a layer", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-cancel', 'Cancel')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, status
    ) VALUES ('cancel-search', 'wf-cancel', 'library-search', 0, 0, '{"query":"alpha"}', 'idle')`);

    const controller = new AbortController();
    controller.abort();

    await expect(
      executeFromNode(
        "wf-cancel",
        "cancel-search",
        undefined,
        undefined,
        undefined,
        undefined,
        controller.signal,
      ),
    ).rejects.toThrow("执行已取消");
  });

  it("does not execute an unrelated sibling branch", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-scope', 'Scope')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, input_data, output_data, status
    ) VALUES
      ('scope-source', 'wf-scope', 'text-input', 0, 0, '{}', '"source"', NULL, 'done'),
      ('scope-selected', 'wf-scope', 'library-save', 200, 0, '{}', NULL, NULL, 'idle'),
      ('scope-sibling', 'wf-scope', 'library-save', 200, 100, '{}', NULL, 'must-stay', 'done')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES
      ('scope-main-edge', 'wf-scope', 'scope-source', 'output', 'scope-selected', 'input'),
      ('scope-sibling-edge', 'wf-scope', 'scope-source', 'output', 'scope-sibling', 'input')`);

    const result = await executeFromNode("wf-scope", "scope-selected");
    const [sibling] = await db
      .select()
      .from(nodes)
      .where(eq(nodes.id, "scope-sibling"));

    expect(result.completed.has("scope-selected")).toBe(true);
    expect(result.completed.has("scope-sibling")).toBe(false);
    expect(sibling.outputData).toBe("must-stay");
  });

  it("reruns a completed function node instead of serving stale output", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-rerun', 'Rerun')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, input_data, output_data, status
    ) VALUES
      ('rerun-source', 'wf-rerun', 'text-input', 0, 0, '{}', '"fresh source"', NULL, 'done'),
      ('rerun-save', 'wf-rerun', 'library-save', 200, 0, '{}', NULL, 'stale-output', 'done')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES ('rerun-edge', 'wf-rerun', 'rerun-source', 'output', 'rerun-save', 'input')`);

    const result = await executeFromNode("wf-rerun", "rerun-save");
    expect(result.completed.get("rerun-save")).toContain("共保存 1 条记录");
    expect(result.completed.get("rerun-save")).not.toBe("stale-output");
  });
});

describe("atomic graph sync", () => {
  it("upserts the current graph and removes stale nodes in one request", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-sync', 'Sync')`);

    const initialResponse = await app.request("/api/nodes/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflowId: "wf-sync",
        canvasState: { store: { phase: "initial" } },
        nodes: [
          {
            id: "sync-a",
            type: "text-input",
            positionX: 0,
            positionY: 0,
            inputData: "hello",
            config: {},
          },
          {
            id: "sync-b",
            type: "analyze",
            positionX: 100,
            positionY: 0,
            inputData: "",
            config: {},
          },
        ],
        connections: [
          {
            id: "sync-edge",
            sourceNodeId: "sync-a",
            sourcePort: "output",
            targetNodeId: "sync-b",
            targetPort: "input",
          },
        ],
      }),
    });
    expect(initialResponse.status).toBe(200);
    expect(await initialResponse.json()).toMatchObject({
      syncedNodes: 2,
      syncedConnections: 1,
      deletedNodes: 0,
    });

    const replacementResponse = await app.request("/api/nodes/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflowId: "wf-sync",
        canvasState: { store: { phase: "replacement" } },
        nodes: [
          {
            id: "sync-a",
            type: "text-input",
            positionX: 20,
            positionY: 30,
            inputData: "updated",
            config: {},
          },
        ],
        connections: [],
      }),
    });
    expect(replacementResponse.status).toBe(200);
    expect(await replacementResponse.json()).toMatchObject({ deletedNodes: 1 });

    const remainingNodes = await db
      .select()
      .from(nodes)
      .where(eq(nodes.workflowId, "wf-sync"));
    const remainingConnections = await db
      .select()
      .from(connections)
      .where(eq(connections.workflowId, "wf-sync"));
    expect(remainingNodes).toHaveLength(1);
    expect(remainingNodes[0].positionX).toBe(20);
    expect(remainingConnections).toHaveLength(0);
    const [updatedWorkflow] = await db
      .select()
      .from(workflows)
      .where(eq(workflows.id, "wf-sync"));
    expect(JSON.parse(updatedWorkflow.canvasState!)).toEqual({
      store: { phase: "replacement" },
    });
  });

  it("rejects cyclic graphs before replacing persisted data", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (id, name) VALUES ('wf-sync-cycle', 'Sync Cycle')`);
    const response = await app.request("/api/nodes/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflowId: "wf-sync-cycle",
        canvasState: { store: {} },
        nodes: [
          { id: "sync-cycle-a", type: "analyze", positionX: 0, positionY: 0, inputData: "", config: {} },
          { id: "sync-cycle-b", type: "summarize", positionX: 100, positionY: 0, inputData: "", config: {} },
        ],
        connections: [
          { id: "sync-cycle-ab", sourceNodeId: "sync-cycle-a", sourcePort: "out", targetNodeId: "sync-cycle-b", targetPort: "in" },
          { id: "sync-cycle-ba", sourceNodeId: "sync-cycle-b", sourcePort: "out", targetNodeId: "sync-cycle-a", targetPort: "in" },
        ],
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "工作流不能包含环形依赖" });
    const persisted = await db
      .select()
      .from(nodes)
      .where(eq(nodes.workflowId, "wf-sync-cycle"));
    expect(persisted).toHaveLength(0);
  });
});

describe("workflow export and import", () => {
  it("round-trips nodes and connections through the public API format", async () => {
    const db = getDb();
    db.run(sql`INSERT INTO workflows (
      id, name, canvas_state
    ) VALUES ('wf-transfer', 'Transfer', '{"store":{"transfer-source":{"id":"transfer-source"},"transfer-target":{"id":"transfer-target"}}}')`);
    db.run(sql`INSERT INTO nodes (
      id, workflow_id, type, position_x, position_y, config, input_data, status
    ) VALUES
      ('transfer-source', 'wf-transfer', 'text-input', 10, 20, '{}', '"hello"', 'done'),
      ('transfer-target', 'wf-transfer', 'analyze', 30, 40, '{}', NULL, 'idle')`);
    db.run(sql`INSERT INTO connections (
      id, workflow_id, source_node_id, source_port, target_node_id, target_port
    ) VALUES (
      'transfer-edge', 'wf-transfer', 'transfer-source', 'output',
      'transfer-target', 'input'
    )`);

    const exportResponse = await app.request(
      "/api/export?workflowId=wf-transfer",
    );
    expect(exportResponse.status).toBe(200);
    const exported = await exportResponse.json();
    expect(exported.connections).toHaveLength(1);
    const [exportedConnection] = exported.connections;
    expect(exportedConnection.sourceNodeId).toBe("transfer-source");
    expect(exportedConnection.targetNodeId).toBe("transfer-target");

    const importResponse = await app.request("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(exported),
    });
    expect(importResponse.status).toBe(201);
    const imported = await importResponse.json();

    const importedNodes = await db
      .select()
      .from(nodes)
      .where(eq(nodes.workflowId, imported.id));
    expect(importedNodes).toHaveLength(2);
    const importedNodeIds = new Set(importedNodes.map((node) => node.id));
    expect(importedNodeIds.has("transfer-source")).toBe(false);
    expect(importedNodeIds.has("transfer-target")).toBe(false);

    const [importedWorkflow] = await db
      .select()
      .from(workflows)
      .where(eq(workflows.id, imported.id));
    const importedCanvas = JSON.parse(importedWorkflow.canvasState!);
    expect(Object.keys(importedCanvas.store).every((id) => importedNodeIds.has(id))).toBe(true);

    const importedExportResponse = await app.request(
      `/api/export?workflowId=${imported.id}`,
    );
    const importedExport = await importedExportResponse.json();
    expect(importedExport.connections).toHaveLength(1);
    expect(importedExport.workflow.name).toBe("Transfer");
  });
});

describe("file upload", () => {
  it("sanitizes the stored name and keeps uploads inside the configured directory", async () => {
    const formData = new FormData();
    formData.set("file", new File(["%PDF-1.7\n"], "../../escape.pdf", {
      type: "application/pdf",
    }));
    formData.set("nodeId", "upload-pdf-node");
    formData.set("workflowId", "wf-a");
    formData.set("nodeType", "pdf-input");

    const response = await app.request("/api/upload", {
      method: "POST",
      body: formData,
    });
    expect(response.status).toBe(201);
    const uploaded = await response.json();
    expect(uploaded.filePath).not.toContain("/");
    expect(uploaded.filePath).not.toContain("\\");

    const storedFile = Bun.file(
      `${process.env.UPLOAD_DIR}/${uploaded.filePath}`,
    );
    expect(await storedFile.exists()).toBe(true);
    await storedFile.delete();
  });
});
