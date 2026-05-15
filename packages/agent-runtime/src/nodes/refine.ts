import { buildCriticPrompt, buildRefinePrompt } from "@researchflow/prompts";
import { defineNode } from "../contracts";
import { collectStream, getInputs, requireApiKey } from "../helpers";
import { parseLLMOutput } from "../output-parser";

interface CritiqueShape {
  overall?: number;
  scores?: Record<string, number>;
  issues?: string[];
  suggestions?: string[];
  passes?: boolean;
  verdict?: string;
}

/**
 * Refine node — iteratively self-improves the upstream draft until a
 * quality threshold is met or maxIterations is exhausted.
 *
 * Each iteration:
 *   1. LLM critiques the current draft
 *   2. If overall >= threshold OR passes=true, stop
 *   3. Otherwise LLM produces a refined version guided by the critique
 *
 * Config:
 *   - instruction?: string    (what to optimise toward)
 *   - maxIterations?: number  (default 2, max 5)
 *   - threshold?: number      (default 7, range 0-10)
 *
 * Output: the final refined text, prefixed with a short iteration log
 * so the user can see how the draft evolved.
 */
export const refineNode = defineNode({
  type: "refine",
  category: "function",
  requiresLLM: true,
  async execute(ctx) {
    requireApiKey(ctx);
    const inputs = getInputs(ctx);
    const initialDraft = inputs.map((i) => i.content).join("\n\n---\n\n");

    const instruction = typeof ctx.config.instruction === "string" ? ctx.config.instruction : "";
    const maxIterations = Math.min(Math.max(Number(ctx.config.maxIterations ?? 2) || 2, 1), 5);
    const threshold = Math.min(Math.max(Number(ctx.config.threshold ?? 7) || 7, 0), 10);

    let current = initialDraft;
    const log: Array<{ iteration: number; overall: number | null; passed: boolean; reason: string }> = [];

    for (let i = 1; i <= maxIterations; i++) {
      // Stream a progress hint so the user sees the loop running.
      ctx.onChunk?.(formatProgress(log, current, `第 ${i} 轮：评审中…`));

      const criticMessages = buildCriticPrompt(
        [{ type: "draft", source: ctx.node.id, content: current }],
        { customSystemPrompt: ctx.customPrompts?.["critic"] },
      );
      const criticRaw = await collectStream(criticMessages, ctx, ctx.llm);
      const critique = (parseLLMOutput(criticRaw) ?? {}) as CritiqueShape;

      const overall = typeof critique.overall === "number" ? critique.overall : null;
      const passed =
        critique.passes === true || (typeof overall === "number" && overall >= threshold);

      log.push({
        iteration: i,
        overall,
        passed,
        reason: critique.verdict ?? (passed ? "达标" : "未达标，继续改进"),
      });

      if (passed) break;
      if (i === maxIterations) break;

      ctx.onChunk?.(formatProgress(log, current, `第 ${i} 轮：根据评审改写…`));

      const refineMessages = buildRefinePrompt(
        current,
        {
          issues: Array.isArray(critique.issues) ? critique.issues : [],
          suggestions: Array.isArray(critique.suggestions) ? critique.suggestions : [],
          verdict: critique.verdict,
        },
        { instruction },
      );
      current = await collectStream(refineMessages, ctx, ctx.llm);
    }

    return { output: formatProgress(log, current) };
  },
});

function formatProgress(
  log: Array<{ iteration: number; overall: number | null; passed: boolean; reason: string }>,
  draft: string,
  pending?: string,
): string {
  const lines: string[] = [];
  lines.push("# 迭代日志");
  for (const entry of log) {
    const score = entry.overall != null ? `${entry.overall.toFixed(1)}/10` : "—";
    const flag = entry.passed ? "✅" : "🔄";
    lines.push(`${flag} **第 ${entry.iteration} 轮** · ${score} · ${entry.reason}`);
  }
  if (pending) lines.push(`⏳ ${pending}`);
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push(draft);
  return lines.join("\n");
}
