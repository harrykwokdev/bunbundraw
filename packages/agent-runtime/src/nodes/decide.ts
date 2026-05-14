import { buildDecidePrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

export const decideNode = defineNode({
  type: "decide",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const joined = inputs.map((i) => i.content).join("\n\n");
    const messages = buildDecidePrompt(
      joined,
      undefined,
      ctx.customPrompts?.["decide"],
    );
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
