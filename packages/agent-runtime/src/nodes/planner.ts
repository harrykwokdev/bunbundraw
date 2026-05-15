import { buildPlannerPrompt } from "@researchflow/prompts";
import { getDb, nodes, connections } from "@researchflow/db";
import { eq } from "drizzle-orm";
import {
  defineNode,
  type CreatedChildNode,
  type CreatedChildConnection,
} from "../contracts";
import { collectStream, requireApiKey } from "../helpers";
import { parseLLMOutput } from "../output-parser";

const KNOWN_DATA_TYPES = new Set([
  "text-input",
  "pdf-input",
  "image-input",
  "arxiv-search",
  "web-fetch",
]);
const KNOWN_FUNCTION_TYPES = new Set([
  "analyze",
  "summarize",
  "idea-gen",
  "evaluate",
  "decide",
  "ask",
]);

interface PlanNode {
  id: string;
  type: string;
  label?: string;
  config?: Record<string, unknown>;
}
interface PlanEdge {
  from: string;
  to: string;
}
interface Plan {
  title?: string;
  rationale?: string;
  nodes: PlanNode[];
  edges: PlanEdge[];
}

const SPACING_X = 260;
const SPACING_Y = 160;

export const plannerNode = defineNode({
  type: "planner",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const goal = String(ctx.config.goal ?? "").trim();
    if (!goal) {
      throw new Error("请在配置中填写研究目标（goal）");
    }

    const messages = buildPlannerPrompt(goal, ctx.customPrompts?.["planner"]);
    const raw = await collectStream(messages, ctx, ctx.llm);

    const parsed = parseLLMOutput(raw) as Plan | null;
    if (!parsed || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
      // Fall back: return raw LLM output so the user can inspect/debug.
      return { output: raw };
    }

    const plan: Plan = {
      title: parsed.title ?? "",
      rationale: parsed.rationale ?? "",
      nodes: parsed.nodes.filter(
        (n) =>
          n && typeof n.id === "string" && typeof n.type === "string" &&
          (KNOWN_DATA_TYPES.has(n.type) || KNOWN_FUNCTION_TYPES.has(n.type)),
      ),
      edges: Array.isArray(parsed.edges)
        ? parsed.edges.filter(
            (e) => e && typeof e.from === "string" && typeof e.to === "string",
          )
        : [],
    };

    if (plan.nodes.length === 0) {
      return { output: raw };
    }

    // Topological layering for left→right layout
    const depthMap = computeDepths(plan);
    const layers = new Map<number, string[]>();
    for (const n of plan.nodes) {
      const d = depthMap.get(n.id) ?? 0;
      if (!layers.has(d)) layers.set(d, []);
      layers.get(d)!.push(n.id);
    }

    const parentX = ctx.node.positionX;
    const parentY = ctx.node.positionY;
    const positionMap = new Map<string, { x: number; y: number }>();
    for (const [depth, ids] of layers) {
      ids.forEach((id, i) => {
        positionMap.set(id, {
          x: parentX + (depth + 1) * SPACING_X,
          y: parentY + (i - (ids.length - 1) / 2) * SPACING_Y,
        });
      });
    }

    // Materialise child nodes & connections in DB
    const db = await getDb();
    const createdNodes: CreatedChildNode[] = [];
    const createdConns: CreatedChildConnection[] = [];

    const idMap = new Map<string, string>(); // plan-local id → real DB id
    for (const pn of plan.nodes) {
      const realId = `${ctx.node.id}-plan-${pn.id}`;
      idMap.set(pn.id, realId);

      const pos = positionMap.get(pn.id) ?? { x: parentX, y: parentY };
      const cfg = pn.config ?? {};
      const cfgJson = JSON.stringify(cfg);
      let inputData = "";
      let outputData = "";
      let status = "idle";

      if (pn.type === "text-input" && typeof cfg.text === "string") {
        // Allow planner to pre-fill text-input bodies
        inputData = JSON.stringify({ text: cfg.text });
        outputData = JSON.stringify(cfg.text);
        status = "done";
      }

      // Check if a child with this id already exists (re-run idempotency)
      const existing = await db
        .select()
        .from(nodes)
        .where(eq(nodes.id, realId));
      if (existing.length > 0) continue;

      await db.insert(nodes).values({
        id: realId,
        workflowId: ctx.node.workflowId,
        type: pn.type,
        positionX: pos.x,
        positionY: pos.y,
        config: cfgJson,
        inputData,
        outputData,
        status,
      });

      createdNodes.push({
        id: realId,
        type: pn.type,
        positionX: pos.x,
        positionY: pos.y,
        config: cfgJson,
        inputData,
        outputData,
        status,
      });
    }

    // Connect planner → first-layer roots, then plan edges between children
    const rootIds = plan.nodes
      .filter((n) => (depthMap.get(n.id) ?? 0) === 0)
      .map((n) => idMap.get(n.id)!)
      .filter(Boolean);

    for (const rid of rootIds) {
      const connId = `${ctx.node.id}-to-${rid}`;
      const existing = await db
        .select()
        .from(connections)
        .where(eq(connections.id, connId));
      if (existing.length > 0) continue;
      await db.insert(connections).values({
        id: connId,
        workflowId: ctx.node.workflowId,
        sourceNodeId: ctx.node.id,
        sourcePort: "out",
        targetNodeId: rid,
        targetPort: "in",
      });
      createdConns.push({
        id: connId,
        workflowId: ctx.node.workflowId,
        sourceNodeId: ctx.node.id,
        sourcePort: "out",
        targetNodeId: rid,
        targetPort: "in",
      });
    }

    for (const edge of plan.edges) {
      const sourceId = idMap.get(edge.from);
      const targetId = idMap.get(edge.to);
      if (!sourceId || !targetId) continue;
      const connId = `${sourceId}-to-${targetId}`;
      const existing = await db
        .select()
        .from(connections)
        .where(eq(connections.id, connId));
      if (existing.length > 0) continue;
      await db.insert(connections).values({
        id: connId,
        workflowId: ctx.node.workflowId,
        sourceNodeId: sourceId,
        sourcePort: "out",
        targetNodeId: targetId,
        targetPort: "in",
      });
      createdConns.push({
        id: connId,
        workflowId: ctx.node.workflowId,
        sourceNodeId: sourceId,
        sourcePort: "out",
        targetNodeId: targetId,
        targetPort: "in",
      });
    }

    // Return the plan as a readable markdown summary for the planner node's
    // own output panel — the children are now on the canvas.
    return {
      output: formatPlanMarkdown(plan),
      createdChildNodes: createdNodes,
      createdChildConnections: createdConns,
    };
  },
});

function computeDepths(plan: Plan): Map<string, number> {
  const incoming = new Map<string, string[]>();
  for (const n of plan.nodes) incoming.set(n.id, []);
  for (const e of plan.edges) {
    if (incoming.has(e.to)) incoming.get(e.to)!.push(e.from);
  }
  const depth = new Map<string, number>();
  const visit = (id: string, stack: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (stack.has(id)) return 0; // cycle guard
    stack.add(id);
    const ups = incoming.get(id) ?? [];
    let d = 0;
    for (const u of ups) {
      d = Math.max(d, visit(u, stack) + 1);
    }
    stack.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const n of plan.nodes) visit(n.id, new Set());
  return depth;
}

function formatPlanMarkdown(plan: Plan): string {
  const lines: string[] = [];
  if (plan.title) {
    lines.push(`# ${plan.title}`);
    lines.push("");
  }
  if (plan.rationale) {
    lines.push(`**编排说明**: ${plan.rationale}`);
    lines.push("");
  }
  lines.push(`## 节点 (${plan.nodes.length})`);
  for (const n of plan.nodes) {
    const cfgPreview = n.config && Object.keys(n.config).length > 0
      ? ` · \`${JSON.stringify(n.config).slice(0, 80)}\``
      : "";
    lines.push(`- **${n.id}** (${n.type})${n.label ? ` — ${n.label}` : ""}${cfgPreview}`);
  }
  if (plan.edges.length > 0) {
    lines.push("");
    lines.push(`## 连接 (${plan.edges.length})`);
    for (const e of plan.edges) {
      lines.push(`- ${e.from} → ${e.to}`);
    }
  }
  lines.push("");
  lines.push("✅ 已在画布上创建对应节点，可逐个运行。");
  return lines.join("\n");
}
