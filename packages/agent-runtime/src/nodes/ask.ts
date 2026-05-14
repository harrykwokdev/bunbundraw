import type { ChatMessage } from "@researchflow/shared";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

export const askNode = defineNode({
  type: "ask",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const messages: ChatMessage[] = [];
    if (ctx.customPrompts?.["ask"]) {
      messages.push({ role: "system", content: ctx.customPrompts["ask"] });
    }
    for (const input of inputs) {
      messages.push({
        role: "user",
        content: `[输入 - ${input.type}]\n<document>\n${input.content}\n</document>`,
      });
    }
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
