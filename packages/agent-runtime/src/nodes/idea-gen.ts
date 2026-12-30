import { buildIdeaGenPrompt } from "@researchflow/prompts";
import { defineNode, type NodeContext } from "../contracts";
import { replaceGeneratedGraph } from "../services/generated-graph";
import { collectStream, getInputs } from "../helpers";
import { parseLLMOutput } from "../output-parser";

async function runMultiSlot(ctx: NodeContext): Promise<string> {
  const config = ctx.config;
  const inputs = getInputs(ctx);
  const slots = config.ideaSlots ?? [];
  const allIdeas: unknown[] = [];

  for (let si = 0; si < slots.length; si++) {
    const slot = slots[si];
    const slotLlm = ctx.slotLlmSettings?.[si] ?? ctx.llm;
    if (!slotLlm?.apiKey) {
      throw new Error(
        `Idea #${si + 1} 未选择模型，请在右侧面板为每个 Idea 配置模型`,
      );
    }
    await ctx.emitStatus("running", {
      errorMessage: null,
      config: JSON.stringify({
        ...config,
        _currentSlot: `${si + 1}/${slots.length}`,
      }),
    });
    const slotMessages = buildIdeaGenPrompt(
      inputs,
      [slot],
      config.focus,
      ctx.customPrompts?.["idea-gen"],
    );
    const slotResult = await collectStream(slotMessages, ctx, slotLlm);
    const parsed = parseLLMOutput(slotResult);
    if (Array.isArray(parsed)) {
      allIdeas.push(...parsed);
    } else {
      allIdeas.push(parsed ?? slotResult);
    }
  }
  return JSON.stringify(allIdeas);
}

async function runSingle(ctx: NodeContext): Promise<string> {
  if (!ctx.llm?.apiKey) {
    throw new Error("未配置 API Key，请在设置中配置模型 API Key");
  }
  const inputs = getInputs(ctx);
  const messages = buildIdeaGenPrompt(
    inputs,
    undefined,
    ctx.config.focus,
    ctx.customPrompts?.["idea-gen"],
  );
  return collectStream(messages, ctx, ctx.llm);
}

export const ideaGenNode = defineNode({
  type: "idea-gen",
  category: "function",
  // requiresLLM: true means at least ctx.llm OR ctx.slotLlmSettings must be valid.
  // We don't pre-check here because validation differs per slot — checked in runMultiSlot.
  requiresLLM: true,
  async execute(ctx) {
    const hasSlots = (ctx.config.ideaSlots?.length ?? 0) > 0;

    const result = hasSlots ? await runMultiSlot(ctx) : await runSingle(ctx);

    const ideas = parseLLMOutput(result);
    if (!Array.isArray(ideas) || !ideas.length) {
      throw new Error("模型没有返回有效的研究方向列表");
    }
    const draft = ideas.map((idea, i) => {
      if (!idea || typeof idea.title !== "string" || typeof idea.description !== "string") {
        throw new Error(`第 ${i + 1} 个研究方向缺少标题或描述`);
      }
      return {
        key: String(i), type: "text-input", config: {},
        x: ctx.node.positionX + i * 230,
        y: ctx.node.positionY + 224,
        text: idea.title + "\n\n" + idea.description,
      };
    });
    return {
      output: JSON.stringify(ideas),
      ...replaceGeneratedGraph(ctx, "idea", draft, []),
    };
  },
});
