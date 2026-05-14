import { buildAnalyzePrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

export const analyzeNode = defineNode({
  type: "analyze",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const messages = buildAnalyzePrompt(inputs, ctx.customPrompts?.["analyze"]);
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
