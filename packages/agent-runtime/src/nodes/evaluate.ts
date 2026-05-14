import { buildEvaluatePrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

export const evaluateNode = defineNode({
  type: "evaluate",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const joined = inputs.map((i) => i.content).join("\n\n");
    const messages = buildEvaluatePrompt(
      joined,
      undefined,
      ctx.customPrompts?.["evaluate"],
    );
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
