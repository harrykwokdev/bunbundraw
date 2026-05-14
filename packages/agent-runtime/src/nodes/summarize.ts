import { buildSummarizePrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

export const summarizeNode = defineNode({
  type: "summarize",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const messages = buildSummarizePrompt(
      inputs,
      ctx.customPrompts?.["summarize"],
    );
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
