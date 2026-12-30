// Exercise the same sync → SSE → reload → sync path used by the canvas.
// The model boundary is stubbed. HTTP handlers, prompts, executors and SQLite are real.
process.env.DATABASE_URL = ":memory:";

import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { Hono } from "hono";
import type { ExecuteRequest, NodeRecord, SyncGraphInput } from "@researchflow/shared";
import * as llm from "@researchflow/llm";

const { nodesRouter } = await import("../src/routes/nodes");
const { connectionsRouter } = await import("../src/routes/connections");
const { workflowsRouter } = await import("../src/routes/workflows");
const { executeRouter } = await import("../src/routes/execute");
const { executeFromNode, exportWorkflow, importWorkflow, listLibraryItems, createLibraryItem } =
  await import("@researchflow/agent-runtime");
const app = new Hono()
  .route("/workflows", workflowsRouter).route("/nodes", nodesRouter)
  .route("/connections", connectionsRouter).route("/execute", executeRouter);

afterEach(() => mock.restore());

const post = (path: string, body: unknown) => app.request(path, {
  method: "POST", body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", "X-Real-IP": crypto.randomUUID() },
});

const model = (name: string) => ({
  model: name, provider: "openai", apiKey: "test-secret-" + name, baseUrl: "https://offline.invalid",
});
const node = (id: string, type: string, config = {}, inputData: unknown = "") => ({
  id, type, config, inputData, outputData: "", positionX: 10, positionY: 50, status: "idle",
});
const edge = (from: string, to: string) => ({
  id: from + "-to-" + to, sourceNodeId: from, targetNodeId: to, sourcePort: "out", targetPort: "in",
});

async function setup(nodes: SyncGraphInput["nodes"], connections: SyncGraphInput["connections"] = []) {
  const wf = await (await post("/workflows", {})).json();
  expect((await post("/nodes/sync", { workflowId: wf.id, canvasState: {}, nodes, connections })).status).toBe(200);
  return String(wf.id);
}

async function load(id: string) {
  const nodes: NodeRecord[] = await (await app.request("/nodes/" + id)).json();
  const connections: SyncGraphInput["connections"] = await (
    await app.request("/connections?workflowId=" + id)
  ).json();
  return { nodes, connections };
}

async function resync(workflowId: string) {
  const { nodes, connections } = await load(workflowId);
  const res = await post("/nodes/sync", {
    workflowId, canvasState: { store: Object.fromEntries(nodes.map((n) => [n.id, { id: n.id }])) },
    nodes: nodes.map((n) => ({
      ...n, config: JSON.parse(n.config || "{}"), inputData: n.inputData ? JSON.parse(n.inputData) : "",
      outputData: n.outputData ?? "",
    })), connections,
  });
  expect(res.status).toBe(200);
  return load(workflowId);
}

async function run(input: ExecuteRequest) {
  const res = await post("/execute", input);
  expect(res.status).toBe(200);
  const body = await res.text();
  expect(body).toEndWith("data: [DONE]\n\n");
  const events = body.split("\n").filter((line) => line.startsWith("data: {")).map((line) => JSON.parse(line.slice(6)));
  return { events, end: events.at(-1) };
}

function mockAnswers(...answers: unknown[]) {
  const requests: llm.StreamOptions[] = [];
  spyOn(llm, "streamChat").mockImplementation(async function* (opts) {
    requests.push(opts);
    if (!answers.length) throw new Error("unexpected extra model request");
    yield JSON.stringify(answers.shift());
  });
  return requests;
}

describe("visual workflow execution", () => {
  it("retains every planned node through save and reload, and only runs the new plan when requested", async () => {
    const plan = {
      nodes: [
        { id: "a", type: "library-search", config: { query: "sample" } },
        { id: "b", type: "arxiv-search", config: { query: "sample" } },
        { id: "c", type: "summarize" }, { id: "d", type: "critic" },
        { id: "e", type: "refine" }, { id: "f", type: "library-save" },
      ],
      edges: [{ from: "a", to: "c" }, { from: "b", to: "c" }, { from: "c", to: "d" },
        { from: "c", to: "e" }, { from: "e", to: "f" }],
    };
    const revised = {
      nodes: [{ id: "a", type: "text-input", inputData: "Revised source" },
        { id: "c", type: "ask", config: { question: "Revised question", _llmConfigId: "untrusted" } }],
      edges: [{ from: "a", to: "c" }],
    };
    const calls = mockAnswers(plan, revised, { answer: "answer" });
    const planner = node("shape:plan", "planner", { goal: "compare", _llmConfigId: "local" });
    const workflowId = await setup([planner, node("unrelated", "text-input")]);
    const request = { workflowId, nodeId: planner.id, modelsByNode: { [planner.id]: { llm: model("planner") } } };
    const first = await run(request);
    expect(first.end.status).toBe("success");
    expect(first.end.completedNodeIds).toEqual([planner.id]);
    expect(first.end.createdChildNodes).toHaveLength(6);
    const saved = await resync(workflowId);
    expect(saved.nodes).toHaveLength(8);
    expect(saved.connections).toHaveLength(5);
    expect(saved.connections.some((c) => c.sourceNodeId === planner.id)).toBe(false);
    expect((await run(request)).end.status).toBe("success");
    const final = await resync(workflowId);
    expect(final.nodes).toHaveLength(4);
    expect(final.connections).toHaveLength(1);
    const ask = final.nodes.find((n) => n.type === "ask")!;
    expect(JSON.parse(ask.config!)).toMatchObject({ question: "Revised question", _llmConfigId: "local" });
    expect(ask.status).toBe("idle");
    const last = await run({ workflowId, nodeId: ask.id, modelsByNode: { [ask.id]: { llm: model("reader") } } });
    expect(last.end.type).toBe("done");
    expect(calls.map((call) => call.model)).toEqual(["planner", "planner", "reader"]);
    expect(JSON.stringify(calls[2].messages)).toContain("Revised source");
    const exported = await exportWorkflow(workflowId);
    expect(JSON.stringify(exported)).not.toContain("test-secret");
    const imported = await load(await importWorkflow(exported!));
    const newParent = imported.nodes.find((n) => n.type === "planner")!;
    expect(newParent.id).toStartWith("shape:");
    expect(JSON.parse(imported.nodes.find((n) => n.type === "ask")!.config!)._parentId).toBe(newParent.id);
  });

  it("rejects malformed, unknown, dangling, cyclic or incompatible plans without replacing the last valid graph", async () => {
    const a = { id: "a", type: "text-input", config: { text: "keep" } };
    const b = { id: "b", type: "ask" };
    const edge = { from: "a", to: "b" };
    const valid = { nodes: [a, b], edges: [edge] };
    const invalid = [
      {}, { nodes: [a, a], edges: [] }, { nodes: [a, { ...b, type: "fake" }], edges: [edge] },
      { nodes: [a], edges: [edge] }, { nodes: [a, b], edges: [] },
      { nodes: [a, b], edges: [edge, { from: "b", to: "a" }] },
      { nodes: [{ ...a, type: "ask" }, b], edges: [edge, { from: "b", to: "a" }] },
      { nodes: [{ id: "a", type: "web-fetch" }], edges: [] },
    ];
    mockAnswers(valid, ...invalid);
    const workflowId = await setup([node("plan-validation", "planner", { goal: "research" })]);
    const req = { workflowId, nodeId: "plan-validation", llmSettings: model("planner") };
    await run(req);
    const before = await load(workflowId);
    for (const _ of invalid) {
      expect((await run(req)).end.type).toBe("error");
      const current = await load(workflowId);
      expect(current.connections).toEqual(before.connections);
      expect(current.nodes.filter((n) => n.type !== "planner")).toEqual(before.nodes.filter((n) => n.type !== "planner"));
    }
  });

  it("protects manual links when a new plan would remove a connected source", async () => {
    const parent = node("protect", "planner", { goal: "preserve the wired branch" });
    const workflowId = await setup([parent, node("manual", "library-save")]);
    const request = { workflowId, nodeId: parent.id, llmSettings: model("planner") };
    const plan = (id: string) => ({ nodes: [{ id, type: "text-input", config: { text: id } }], edges: [] });
    mockAnswers(plan("first"), plan("next"), plan("first"));
    const source = (await run(request)).end.createdChildNodes[0];
    const wire = edge(source.id, "manual");
    expect((await post("/nodes/sync", {
      workflowId, canvasState: {}, connections: [wire],
      nodes: [parent, node("manual", "library-save"),
        node(source.id, source.type, JSON.parse(source.config), { text: "first" })],
    })).status).toBe(200);
    const result = await run(request);
    expect(result.end.status).toBe("failed");
    expect(result.end.error).toContain("计划外");
    const saved = await load(workflowId);
    expect(saved.connections).toMatchObject([wire]);
    expect(saved.nodes.map((n) => n.id).sort()).toEqual(["manual", "protect", source.id]);
    expect((await run({ workflowId, nodeId: "manual" })).end.status).toBe("success");
    const prior = (await load(workflowId)).nodes.find((n) => n.id === "manual")!.outputData;
    expect(prior).toContain("已存入文献库");
    expect((await run(request)).end.status).toBe("success");
    const updated = await load(workflowId);
    expect(updated.connections).toMatchObject([wire]);
    expect(updated.nodes.find((n) => n.id === "manual")).toMatchObject({ status: "stale", outputData: prior });
  });

  it("restores the whole legacy plan on import and replans without running old descendants", async () => {
    const original = [
      node("p", "planner", { goal: "upgrade" }),
      node("p-plan-a", "text-input", {}, { text: "old" }),
      node("p-plan-b", "ask", { question: "old" }),
    ];
    const workflowId = await importWorkflow({
      workflow: { name: "legacy" }, nodes: original,
      connections: [edge("p", "p-plan-a"), edge("p-plan-a", "p-plan-b")],
    });
    const before = await load(workflowId);
    const parent = before.nodes.find((n) => n.type === "planner")!;
    expect(before.connections).toHaveLength(1);
    for (const child of before.nodes.filter((n) => n.id !== parent.id)) {
      expect(JSON.parse(child.config!)._parentId).toBe(parent.id);
    }
    const calls = mockAnswers({ nodes: [{ id: "a", type: "text-input", inputData: "new" }], edges: [] });
    const { end } = await run({ workflowId, nodeId: parent.id, llmSettings: model("upgrade") });
    expect(end.status).toBe("success");
    expect(calls).toHaveLength(1);
    const after = await resync(workflowId);
    expect(after.connections).toHaveLength(0);
    expect(after.nodes).toHaveLength(2);
    expect(after.nodes.find((n) => n.type === "text-input")?.outputData).toBe("new");
  });

  it("routes tool-started runs by node and by idea slot and keeps generated ideas out of data edges", async () => {
    await createLibraryItem({ source: "sample", title: "topic", content: "sample paper" });
    const idea = { title: "Title", description: "Description" };
    const calls = mockAnswers({ summary: "summary" }, [idea], [idea], { answer: "complete" });
    const workflowId = await setup([
      node("search", "library-search", { query: "topic" }), node("review", "analyze"),
      node("ideas", "idea-gen", { ideaSlots: [{ style: "a" }, { style: "b" }] }),
      node("question", "ask"),
    ], [edge("search", "review"), edge("review", "ideas"), edge("ideas", "question")]);
    const { end } = await run({
      workflowId, nodeId: "search",
      modelsByNode: {
        review: { llm: model("alpha") }, ideas: { slots: { 0: model("beta"), 1: model("gamma") } },
        question: { llm: model("delta") },
      },
    });
    expect(end.status).toBe("success");
    expect(calls.map((call) => call.model)).toEqual(["alpha", "beta", "gamma", "delta"]);
    const after = await resync(workflowId);
    expect(after.connections).toHaveLength(3);
    expect(after.nodes.filter((n) => n.type === "text-input")).toHaveLength(2);
    expect(JSON.stringify(after)).not.toContain("test-secret");
    expect(JSON.parse(after.nodes.find((n) => n.id === "question")!.config!)._model).toBe("delta");
  });

  it("does not send a no-results search notice to the research model", async () => {
    const workflowId = await setup([
      node("empty-search", "library-search", { query: crypto.randomUUID() }),
      node("empty-answer", "ask"),
    ], [edge("empty-search", "empty-answer")]);
    const calls = mockAnswers();
    const { end } = await run({ workflowId, nodeId: "empty-answer", llmSettings: model("reader") });
    expect(end.status).toBe("failed");
    expect(end.error).toContain("没有可用的研究材料");
    expect(calls).toHaveLength(0);
  });

  it("validates quotes against each paper and preserves their numbering through transfer", async () => {
    const search = { ...node("citations-source", "arxiv-search"), status: "done",
      outputData: "# arXiv 检索：sample\n## 1. Paper A\nFirst paper only.\n## 2. Paper B\nSecond paper only." };
    const workflowId = await setup([search, node("citations-answer", "ask", { question: "Compare." })],
      [edge("citations-source", "citations-answer")]);
    const answer = "Results [1][2][7].";
    const proposed = [{id: 1, quote: "First paper only."}, {id: 2, quote: "First paper only."}];
    const request = spyOn(llm, "streamChat").mockImplementation(async function* () {
      yield answer;
      yield "\n<evidence>" + JSON.stringify(proposed) + "</evidence>";
    });
    const { end } = await run({ workflowId, nodeId: "citations-answer", scope: "node", llmSettings: model("reader") });
    expect(end.status).toBe("success");
    expect(request.mock.calls[0][0].messages[1].content).not.toContain("Second paper");
    expect(request.mock.calls[0][0].messages[2].content).toContain("Second paper");
    const original = await resync(workflowId);
    const imported = await load(await importWorkflow((await exportWorkflow(workflowId))!));
    for (const graph of [original, imported]) {
      const result = graph.nodes.find((n) => n.type === "ask")!;
      expect(result.outputData).toBe(answer);
      const config = JSON.parse(result.config!);
      expect(config._sourceIds).toEqual([graph.nodes.find((n) => n.type === "arxiv-search")!.id]);
      expect(config._evidence.quotes).toEqual([proposed[0]]);
      expect(config._evidence.rejected.sort()).toEqual([2, 7]);
    }
  });

  it("only reuses successful tool output, never a serialized empty input", async () => {
    await createLibraryItem({ source: "sample", title: "target-paper", content: "real evidence" });
    const workflowId = await setup([node("lookup", "library-search", { query: "target-paper" }),
      node("archive", "library-save")], [edge("lookup", "archive")]);
    const first = await run({ workflowId, nodeId: "archive" });
    expect(first.events.some((e) => e.nodeId === "lookup" && e.status === "running")).toBe(true);
    const [saved] = await listLibraryItems({ workflowId });
    expect(saved.content).toContain("real evidence");
    await resync(workflowId);
    const next = await run({ workflowId, nodeId: "archive" });
    expect(next.events.some((e) => e.nodeId === "lookup" && e.cached)).toBe(true);
    const direct = await run({ workflowId, nodeId: "lookup" });
    expect(direct.events.some((e) => e.cached)).toBe(false);
  });

  it("reports blocked nodes and a failed run instead of a false success on empty input", async () => {
    const workflowId = await setup([node("empty", "text-input", {}, { text: " " }),
      node("blocked", "library-save")], [edge("empty", "blocked")]);
    const { events, end } = await run({ workflowId, nodeId: "blocked" });
    expect(end).toMatchObject({ type: "error", status: "failed", failedNodeIds: ["empty"], blockedNodeIds: ["blocked"] });
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(await listLibraryItems({ workflowId })).toHaveLength(0);
  });

  it("rejects missing PDF content and null text even when an old result was saved", async () => {
    for (const type of ["text-input", "pdf-input"]) {
      const source = { ...node("invalid-" + type, type, {}, null), status: "done", outputData: "stale" };
      const sink = node("archive-" + type, "library-save");
      const workflowId = await setup([source, sink], [edge(source.id, sink.id)]);
      const { end } = await run({ workflowId, nodeId: sink.id });
      expect(end).toMatchObject({ status: "failed", failedNodeIds: [source.id], blockedNodeIds: [sink.id] });
      expect(await listLibraryItems({ workflowId })).toHaveLength(0);
    }
  });

  it("preserves a successful branch while reporting a sibling failure", async () => {
    const workflowId = await setup([node("root", "text-input", {}, { text: "body" }),
      node("good", "library-save"), node("bad", "ask")], [edge("root", "good"), edge("root", "bad")]);
    const { end } = await run({ workflowId, nodeId: "root", modelsByNode: {}, llmSettings: model("never") });
    expect(end).toMatchObject({ type: "partial", status: "partial", failedNodeIds: ["bad"] });
    expect(end.completedNodeIds).toContain("good");
    expect((await listLibraryItems({ workflowId }))[0].content).toBe("body");
  });

  it("cancels active and queued work, and protects in-flight state from canvas saves", async () => {
    const workflowId = await setup([node("cancel-source", "text-input", {}, "source"),
      node("cancel-ask", "ask"), node("cancel-save", "library-save")],
      [edge("cancel-source", "cancel-ask"), edge("cancel-ask", "cancel-save")]);
    const runId = crypto.randomUUID();
    const ready = Promise.withResolvers<void>();
    spyOn(llm, "streamChat").mockImplementation(async function* (opts) {
      yield "partial";
      ready.resolve();
      await new Promise<void>((resolve) => opts.abortSignal!.addEventListener("abort", () => resolve(), { once: true }));
    });
    const running = run({ workflowId, nodeId: "cancel-ask", runId, llmSettings: model("slow") });
    await ready.promise;
    expect((await post("/nodes/sync", { workflowId, nodes: [], connections: [], canvasState: {} })).status).toBe(409);
    expect((await (await post("/execute/cancel", { workflowId, runId: crypto.randomUUID() })).json()).cancelled).toBe(false);
    expect((await (await post("/execute/cancel", { workflowId, runId })).json()).cancelled).toBe(true);
    expect((await running).end).toMatchObject({
      type: "cancelled", status: "cancelled", completedNodeIds: ["cancel-source"],
      failedNodeIds: [], blockedNodeIds: [],
    });
    const graph = await load(workflowId);
    expect(graph.nodes.map((n) => n.status).sort()).toEqual(["cancelled", "cancelled", "done"]);
    expect((await executeFromNode(workflowId, "cancel-ask")).status).toBe("failed");
  });
});

describe("human-reviewed execution scopes", () => {
  it("runs all reviewed steps once without calling the planner or writing to an external branch", async () => {
    const owner = (key: string) => ({ _parentId: "review-plan", _planNodeId: key });
    const workflowId = await setup([
      node("review-plan", "planner", { goal: "review" }),
      node("step-source", "text-input", owner("a"), { text: "evidence" }),
      node("step-answer", "ask", owner("b")),
      node("step-standalone", "text-input", owner("c"), { text: "not connected" }),
      node("step-sibling", "ask", owner("d")),
      node("outside", "library-save"),
    ], [edge("step-source", "step-answer"), edge("step-source", "step-sibling"), edge("step-answer", "outside")]);
    const calls = mockAnswers("first [1]", "second [1]");
    const { end } = await run({
      workflowId, nodeId: "review-plan", scope: "plan",
      modelsByNode: { "step-answer": { llm: model("research") }, "step-sibling": { llm: model("peer") } },
    });
    expect(end.status).toBe("success");
    expect(end.completedNodeIds.sort()).toEqual(["step-answer", "step-sibling", "step-source", "step-standalone"]);
    expect(calls.map((c) => c.model).sort()).toEqual(["peer", "research"]);
    const state = await load(workflowId);
    expect(state.nodes.find((n) => n.id === "review-plan")?.status).toBe("idle");
    expect(state.nodes.find((n) => n.id === "outside")?.status).toBe("idle");
    expect(await listLibraryItems({ workflowId })).toHaveLength(0);
  });

  it("a follow-up uses two existing results, persists citation order and marks previous dependents stale", async () => {
    const ready = (id: string, outputData: string) => ({
      ...node(id, "ask"), outputData, status: "done",
    });
    const workflowId = await setup([
      ready("previous-question", "earlier response"), ready("other-answer", "second opinion"),
      node("follow", "ask", { question: "compare" }), ready("review-of-follow", "old result"),
      node("never-write", "library-save"),
    ], [edge("previous-question", "follow"), edge("other-answer", "follow"),
      edge("follow", "review-of-follow"), edge("follow", "never-write")]);
    const calls = mockAnswers("comparison [1][2]");
    const result = await run({
      workflowId, nodeId: "follow", scope: "node", modelsByNode: { follow: { llm: model("chosen") } },
    });
    expect(result.end.status).toBe("success");
    expect(result.events.filter((event) => event.cached)).toHaveLength(2);
    expect(calls).toHaveLength(1);
    const graph = await resync(workflowId);
    expect(graph.nodes.find((n) => n.id === "review-of-follow")).toMatchObject({ status: "stale", outputData: "old result" });
    expect(graph.nodes.find((n) => n.id === "never-write")?.status).toBe("idle");
    const ids = JSON.parse(graph.nodes.find((n) => n.id === "follow")!.config!)._sourceIds;
    expect(ids).toHaveLength(2);
    for (const [index, id] of ids.entries()) {
      expect(calls[0].messages[index + 1].content).toContain("[材料 " + (index + 1));
      expect(calls[0].messages[index + 1].content).toContain(graph.nodes.find((n) => n.id === id)!.outputData!);
    }
    const transferred = await load(await importWorkflow((await exportWorkflow(workflowId))!));
    const answer = transferred.nodes.find((n) => JSON.parse(n.config!).question === "compare")!;
    const importedIds = JSON.parse(answer.config!)._sourceIds;
    expect(importedIds.every((id: string) => transferred.connections.some((c) =>
      c.targetNodeId === answer.id && c.sourceNodeId === id))).toBe(true);
  });

  it("blocks missing upstream results before any work, including an already configured model", async () => {
    const workflowId = await setup([node("unready", "web-fetch", { url: "https://example.invalid" }),
      node("wait-for-it", "ask")], [edge("unready", "wait-for-it")]);
    const calls = mockAnswers();
    const { end, events } = await run({ workflowId, nodeId: "wait-for-it", scope: "node", llmSettings: model("unused") });
    expect(end.type).toBe("error");
    expect(events).toHaveLength(1);
    expect(calls).toHaveLength(0);
    expect((await load(workflowId)).nodes.every((n) => n.status === "idle")).toBe(true);
    expect((await run({ workflowId, nodeId: "wait-for-it", scope: "plan" })).end.status).toBe("failed");
  });
});
