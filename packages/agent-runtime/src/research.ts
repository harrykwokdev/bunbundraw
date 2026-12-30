import {
  DEFAULT_SYSTEM_PROMPTS, QUOTE_RULE, evidenceFocus, evidenceLabel, researchMaterials, traceEvidence,
  type ChatMessage, type EvidenceItem,
} from '@researchflow/shared';
import { buildAnalyzePrompt, buildSummarizePrompt } from '@researchflow/prompts';
import type { NodeContext } from './contracts';
import { collectStream, requireApiKey } from './helpers';
import { parseLLMOutput } from './output-parser';

function researchPrompt(ctx: NodeContext, items: EvidenceItem[]) {
  const type = ctx.node.type;
  const focus = evidenceFocus(ctx.config);
  const custom = ctx.customPrompts?.[type];
  const instructions = '本次任务：' + (focus || '结合全部材料给出有依据的分析。') +
    '\n事实与数字用 [1] 或 [1][2] 标出本次材料编号，上游模型结果只作参考。避免从“缺少证据”跳到“反例已经成立”。每篇最多给出三条关键引文，优先覆盖含有实验数值的原句和直接比较的原句。' + QUOTE_RULE;
  if (type === 'ask') {
    const messages: ChatMessage[] = [{ role: 'system', content: custom || DEFAULT_SYSTEM_PROMPTS.ask }];
    items.forEach((item,i) => messages.push({
      role: 'user', content: `[材料 ${i + 1} · ${evidenceLabel(item)}]\n<document>\n${item.content}\n</document>`,
    }));
    messages.push({ role: 'user', content: instructions +
      '\n正文后另起一行输出 <evidence>引文 JSON 数组</evidence>，除此之外无需来源清单。' });
    return messages;
  }
  const build = type === 'summarize' ? buildSummarizePrompt : buildAnalyzePrompt;
  const messages = build(items.map((item) => ({ ...item, source: evidenceLabel(item) })), custom);
  messages[messages.length - 1].content += '\n\n' + instructions +
    '\n保留指定的 JSON 格式，在对象内增加 evidence 数组，其余字段用带引用编号的文本。每个数组元素按指定类型输出，勿将引文写入其他字段。';
  return messages;
}

export function separateEvidence(raw: string, markdown: boolean): { output: string; proposed?: unknown } {
  if (markdown) {
    const marker = raw.search(/<evidence>/i);
    if (marker < 0) return { output: raw };
    const block = raw.slice(marker + 10).split(/<\/evidence>/i)[0].trim();
    return { output: raw.slice(0, marker).trimEnd(), proposed: parseLLMOutput(block) };
  }
  const parsed = parseLLMOutput(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !('evidence' in parsed)) {
    return { output: raw };
  }
  const { evidence, ...rest } = parsed;
  return { output: JSON.stringify(rest), proposed: evidence };
}

export async function runResearch(ctx: NodeContext) {
  requireApiKey(ctx);
  const { items, omitted } = researchMaterials(ctx.upstreamOutputs, evidenceFocus(ctx.config));
  if (!items.length || !items.some((item) => item.kind !== '检索无结果' && item.content.trim())) {
    throw new Error('没有可用的研究材料，请检查连线或调整检索词');
  }
  const markdown = ctx.node.type === 'ask';
  const raw = await collectStream(researchPrompt(ctx, items), {
    ...ctx,
    onChunk: markdown ? (text) => ctx.onChunk?.(text.split(/<evidence>/i)[0]) : ctx.onChunk,
  }, ctx.llm);
  const { output, proposed } = separateEvidence(raw, markdown);
  if (!output.trim()) throw new Error('没有生成研究正文，请重试');
  if (ctx.config._previousAnswerId) {
    delete ctx.config._review;
    ctx.config._reviewStatus = 'pending';
  }
  ctx.config._sourceIds = ctx.upstreamOutputs.map((item) => item.nodeId);
  ctx.config._evidence = traceEvidence(items, omitted, output, proposed);
  return { output };
}
