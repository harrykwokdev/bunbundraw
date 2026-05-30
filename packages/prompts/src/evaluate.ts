import { DEFAULT_SYSTEM_PROMPTS, type ChatMessage } from '@researchflow/shared';

export function buildEvaluatePrompt(
  ideasText: string,
  referenceContext?: string,
  customSystemPrompt?: string,
): ChatMessage[] {
  const system: ChatMessage = {
    role: 'system',
    content: customSystemPrompt || DEFAULT_SYSTEM_PROMPTS.evaluate,
  };

  const contextSection = referenceContext
    ? `\n\n【参考背景】\n<document>\n${referenceContext}\n</document>\n`
    : '';

  const user: ChatMessage = {
    role: 'user',
    content: `请对以下研究方向进行五维度评分评价：${contextSection}\n\n【研究方向】\n<document>\n${ideasText}\n</document>`,
  };

  return [system, user];
}
