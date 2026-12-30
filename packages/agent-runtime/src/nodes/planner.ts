import { buildPlannerPrompt } from "@researchflow/prompts";
import { getModule, planSchema, type Plan } from "@researchflow/shared";
import { defineNode } from "../contracts";
import { collectStream, requireApiKey } from "../helpers";
import { parseLLMOutput } from "../output-parser";
import { replaceGeneratedGraph } from "../services/generated-graph";
import { validateGraph } from "../services/graph-sync";

function validatePlan(raw: string): Plan {
  const parsed = planSchema.safeParse(parseLLMOutput(raw));
  if (!parsed.success) {
    throw new Error("规划结果格式无效，需要包含节点和连线的 JSON 计划，请重新规划");
  }
  const plan = parsed.data;
  validateGraph({
    nodes: plan.nodes,
    connections: plan.edges.map(({ from, to }, i) => ({
      id: String(i), sourceNodeId: from, targetNodeId: to, sourcePort: "out", targetPort: "in",
    })),
  });
  for (const node of plan.nodes) {
    const mod = getModule(node.type);
    if (!mod.plannerHint) throw new Error(`规划器不支持节点 ${node.type}`);
    if (mod.category === "function" && !plan.edges.some((e) => e.to === node.id)) {
      throw new Error(`计划中的${mod.label}节点 ${node.id} 缺少上游材料`);
    }
    // Only accept declared configuration. Model selection and ownership are local.
    const config: Record<string, unknown> = {};
    for (const opt of mod.configurable ?? []) {
      const value = node.config[opt.field];
      if (value == null) continue;
      if (opt.type === "select" ? !opt.options?.some((o) => o.value === value)
        : typeof value !== (opt.type === "number" ? "number" : "string")) {
        throw new Error(`节点 ${node.id} 的${opt.label}无效`);
      }
      config[opt.field] = value;
    }
    if (node.type === "text-input") {
      config.text = node.config.text ?? (typeof node.inputData === "string" ? node.inputData : node.inputData?.text);
    }
    if (mod.category === "data") {
      const value = config.query ?? config.url ?? config.text;
      if (typeof value !== "string" || !value.trim()) throw new Error(`节点 ${node.id} 缺少${mod.label}内容`);
      if (config.url && !/^https?:\/\//i.test(value)) throw new Error(`节点 ${node.id} 网址无效`);
    }
    node.config = config;
  }
  return plan;
}

export const plannerNode = defineNode({
  type: "planner",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const goal = String(ctx.config.goal ?? "").trim();
    if (!goal) throw new Error("请在配置中填写研究目标");
    const messages = buildPlannerPrompt(goal, ctx.customPrompts?.planner);
    const plan = validatePlan(await collectStream(messages, ctx, ctx.llm));
    ctx.config._planGoal = goal;
    ctx.config._planTitle = plan.title || "研究计划";
    ctx.config._rationale = plan.rationale;
    const depth = new Map<string, number>();
    // The graph has already passed cycle and endpoint validation.
    function level(id: string): number {
      if (!depth.has(id)) {
        const inputs = plan.edges.filter((e) => e.to === id);
        depth.set(id, Math.max(0, ...inputs.map((e) => level(e.from) + 1)));
      }
      return depth.get(id)!;
    }
    const draft = plan.nodes.map((node) => {
      const peers = plan.nodes.filter((peer) => level(peer.id) === level(node.id));
      const { text, ...config } = node.config;
      if (getModule(node.type).requiresLLM && typeof ctx.config._llmConfigId === "string") {
        config._llmConfigId = ctx.config._llmConfigId;
        config._inheritedModelId = ctx.config._llmConfigId;
        if (ctx.config._modelVersion) config._modelVersion = ctx.config._modelVersion;
      }
      if (node.label) config._label = node.label;
      if (node.purpose) config._purpose = node.purpose;
      if (node.type === "ask" && !String(config.question ?? "").trim()) config.question = goal;
      return {
        key: node.id, type: node.type, config,
        text: typeof text === "string" ? text : undefined,
        x: ctx.node.positionX + (level(node.id) + 1) * 310,
        y: ctx.node.positionY + (peers.indexOf(node) - (peers.length - 1) / 2) * 224,
      };
    });
    return {
      output: formatPlanMarkdown(plan),
      ...replaceGeneratedGraph(ctx, "plan", draft, plan.edges),
    };
  },
});

function formatPlanMarkdown(plan: Plan): string {
  const lines = [`# ${plan.title || "研究计划"}`, ""];
  if (plan.rationale) lines.push(plan.rationale, "");
  lines.push(`## ${plan.nodes.length} 个节点 · ${plan.edges.length} 条数据连线`, "");
  for (const n of plan.nodes) {
    const mod = getModule(n.type);
    const label = n.label && n.label !== mod.label ? ` · ${n.label}` : "";
    const sources = plan.edges.filter((e) => e.to === n.id).map((e) => e.from);
    const details = n.config.query ?? n.config.url ?? n.config.question ?? n.config.instruction;
    const path = sources.length ? `${sources.join(" + ")} → ${n.id}` : n.id;
    lines.push(`- **${mod.label}${label}** · \`${path}\``);
    if (details) lines.push(`  ${String(details).slice(0, 120)}`);
  }
  return lines.join("\n");
}
