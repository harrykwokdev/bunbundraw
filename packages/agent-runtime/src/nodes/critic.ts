import { buildCriticPrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";

/**
 * Critic node — judges upstream output along several dimensions and
 * emits a structured critique. Output is JSON conforming to CriticOutput
 * (see output-parser.ts) — the panel renders it as a score card.
 *
 * Config:
 *   - dimensions?: string[]   (default: novelty / depth / evidence / clarity / feasibility)
 *   - rubric?: string         (extra scoring guidance the prompt should respect)
 *   - threshold?: number      (informational — used by downstream refine nodes)
 */
export const criticNode = defineNode({
  type: "critic",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const dimensions = Array.isArray(ctx.config.dimensions)
      ? (ctx.config.dimensions as string[])
      : undefined;
    const rubric = typeof ctx.config.rubric === "string" ? ctx.config.rubric : undefined;

    const messages = buildCriticPrompt(inputs, {
      dimensions,
      rubric,
      customSystemPrompt: ctx.customPrompts?.["critic"],
    });
    const output = await collectStream(messages, ctx, ctx.llm);
    return { output };
  },
});
