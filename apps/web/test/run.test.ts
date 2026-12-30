import { describe, expect, it } from "bun:test";
import type { AppSettings } from "../src/store/settings-store";
import type { WorkflowNode } from "../src/store/workflow-store";
import { planRun } from "../src/lib/run-plan";
import { runEvents } from "../src/lib/run-events";

const settings: AppSettings = {
  activeId: "other",
  configs: ["a", "b", "other"].map((id) => ({
    id, model: "model-" + id, provider: "openai", apiKey: "key-" + id, baseUrl: "",
  })),
  promptTemplates: {},
};

function node(id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode {
  return { id, type, config, x: 0, y: 0, w: 240, h: 180, status: "idle", inputData: "", outputData: "" };
}
const edge = (from: string, to: string) => ({
  id: from + "-" + to, sourceNodeId: from, targetNodeId: to, sourcePort: "out", targetPort: "in",
});

describe("canvas run preparation", () => {
  it("sends only models in the execution scope, including dependencies and distinct slot bindings", () => {
    const { request, order } = planRun("wf", "tool", [
      node("tool", "library-search"), node("otherSource", "text-input"),
      node("review", "analyze", { _llmConfigId: "a" }),
      node("generate", "idea-gen", { ideaSlots: [{ llmConfigId: "b" }, { llmConfigId: "a" }] }),
      node("unrelated", "critic", { _llmConfigId: "other" }),
    ], [edge("tool", "generate"), edge("otherSource", "review"),
      edge("review", "generate"), edge("otherSource", "unrelated")], settings);
    expect(order).toEqual(["tool", "otherSource", "review", "generate"]);
    expect(request.modelsByNode?.review.llm?.model).toBe("model-a");
    expect(request.modelsByNode?.generate.slots?.[0].model).toBe("model-b");
    expect(request.modelsByNode?.generate.slots?.[1].model).toBe("model-a");
    expect(JSON.stringify(request)).not.toContain("key-other");
  });

  it("identifies missing credentials before a tool or a model makes any request", () => {
    const build = () => planRun("wf", "tool", [node("tool", "arxiv-search"), node("q", "ask")],
      [edge("tool", "q")], settings);
    expect(build).toThrow("回答");
    expect(() => planRun("wf", "idea", [node("idea", "idea-gen", { ideaSlots: [{}] })], [], settings))
      .toThrow("Idea #1");
  });

  it("preserves pure tool execution without any provider", () => {
    const { request } = planRun("wf", "tool", [node("tool", "web-fetch")], [], { ...settings, configs: [] });
    expect(request.modelsByNode).toEqual({});
  });

  it("parses partial status and UTF-8 text across fragmented SSE frames", async () => {
    const text = 'data: {"type":"chunk","nodeId":"n","text":"材料"}\r\n\r\n' +
      'data: {"type":"partial","status":"partial","failedNodeIds":["bad"],"completedNodeIds":["n"],"blockedNodeIds":[]}\n\ndata: [DONE]';
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(text)) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    });
    const events = await Array.fromAsync(runEvents(new Response(stream)));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ text: "材料" });
    expect(events[1]).toMatchObject({ status: "partial", failedNodeIds: ["bad"] });
  });
});

describe("agent canvas interactions", () => {
  it("keeps independent plan steps in the same order after cards are raised or reloaded", () => {
    const planner = node("plan", "planner");
    const step = (id: string, key: string) => node(id, "text-input", { _parentId: "plan", _planNodeId: key });
    const cards = [planner, step("a", "n10"), step("b", "n2"), step("z", "n1")];
    for (const nodes of [cards, cards.toReversed()]) {
      const { order } = planRun("wf", "plan", nodes, [], settings, "plan");
      expect(order).toEqual(["z", "b", "a"]);
    }
  });

  it("routes a follow-up wire around cards without bending clear connections", async () => {
    const { wirePath } = await import("../src/components/canvas/wire");
    const start = { x: 0, y: 50 };
    const end = { x: 400, y: 50 };
    const card = { left: 70, right: 310, top: 0, bottom: 180 };
    expect(wirePath(start, end, [card], 1)).toContain(",-20 H");
    expect(wirePath(start, end, [], 1)).not.toContain(" H");
  });

  it("uses only the selected model when asking about a previous answer", () => {
    const upstream = { ...node("earlier", "ask"), status: "done" as const, outputData: "kept" };
    const { request, order } = planRun("wf", "follow-up", [
      node("earlier-input", "analyze"), upstream, node("follow-up", "ask", { _llmConfigId: "b" }),
      node("other", "library-save"),
    ], [edge("earlier-input", "earlier"), edge("earlier", "follow-up"), edge("follow-up", "other")], settings, "node");
    expect(order).toEqual(["earlier", "follow-up"]);
    expect(request.scope).toBe("node");
    expect(Object.keys(request.modelsByNode!)).toEqual(["follow-up"]);
    expect(() => planRun("wf", "next", [{ ...upstream, status: "stale" }, node("next", "ask")],
      [edge("earlier", "next")], settings, "node")).toThrow("请先运行");
  });

  it("can inspect text, decisions and completed outputs without treating a stale result as usable", async () => {
    const { canAskAbout, positionForAgent } = await import("../src/lib/canvas-agent");
    const decision = { ...node("n", "decide"), status: "done" as const, outputData: "selected" };
    expect(canAskAbout(decision)).toBe(true);
    expect(canAskAbout({ ...decision, status: "stale" })).toBe(false);
    expect(canAskAbout({ ...node("t", "text-input"), inputData: { text: "draft" } })).toBe(true);
    expect(canAskAbout(node("t", "text-input"))).toBe(false);
    const next = { ...node("next", "ask"), x: 332 };
    const pos = positionForAgent([decision, next], [decision], { x: 0, y: 0 });
    expect(pos.x).toBeGreaterThan(decision.w);
    expect(pos.y).toBeGreaterThan(next.h);
  });
});

describe("research inspector", () => {
  it("keeps the saved configuration intact when choosing a model version on one node", () => {
    const { request } = planRun("wf", "answer", [
      node("answer", "ask", { _llmConfigId: "a", _modelVersion: "deepseek-flash" }),
    ], [], settings, "node");
    expect(request.modelsByNode?.answer.llm?.model).toBe("deepseek-flash");
    expect(request.modelsByNode?.answer.llm?.apiKey).toBe("key-a");
    expect(settings.configs[0].model).toBe("model-a");
  });

  it("disables citation jumps if the cited output changed or the answer became stale", async () => {
    const { resolveSources } = await import("../src/lib/evidence");
    const { traceEvidence, researchMaterials } = await import("@researchflow/shared");
    const paper = { ...node("paper", "text-input"), status: "done" as const, outputData: "A recorded measurement" };
    const { items } = researchMaterials([{ nodeId: paper.id, nodeType: paper.type, data: paper.outputData }], "");
    const outputData = "Finding [1]";
    const trace = traceEvidence(items, 0, outputData, [{ id: 1, quote: paper.outputData }]);
    const result = { ...node("a", "ask", { _sourceIds: ["paper"], _evidence: trace }), outputData, status: "done" as const };
    expect(resolveSources(result, [paper]).items[0].quotes).toEqual([paper.outputData]);
    expect(resolveSources(result, [{ ...paper, outputData: "Another measurement" }]).changed).toBe(true);
    expect(resolveSources({ ...result, status: "stale" }, [paper]).items).toHaveLength(0);
  });
});

it('ignores old streams, repeated branch payloads and late tokens after a terminal event', async () => {
  const events = [
    { runId: "prior", sequence: 12, type: "branch" },
    { sequence: 1, type: "branch" }, { sequence: 1, type: "branch" }, { sequence: 2, type: "branch" },
    { sequence: 3, type: "chunk", text: "draft" }, { sequence: 2, type: "chunk", text: "old" },
    { sequence: 4, type: "cancelled" }, { sequence: 5, type: "chunk", text: "late" },
  ];
  const sse = events.map(e => 'data: ' + JSON.stringify({ runId: "active", ...e }) + '\n\n').join('');
  const seen = await Array.fromAsync(runEvents(new Response(sse), 'active'));
  expect(seen.map(e => e.type)).toEqual(['branch', 'chunk', 'cancelled']);
});
