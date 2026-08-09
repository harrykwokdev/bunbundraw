import { DEFAULT_SYSTEM_PROMPTS, type ChatMessage } from '@researchflow/shared';

export function buildDecidePrompt(
  evalText: string,
  ideasText?: string,
  customSystemPrompt?: string,
): ChatMessage[] {
  const system: ChatMessage = {
    role: 'system',
    content: customSystemPrompt || DEFAULT_SYSTEM_PROMPTS.decide,
  };

  const ideasSection = ideasText
    ? `\n\n【研究方向详情】\n<document>\n${ideasText}\n</document>`
    : '';

  const user: ChatMessage = {
    role: 'user',
    content: `请基于以下评审结果，推荐一个最优的研究方向，并给出风险分析和下一步行动建议：\n\n【评审结果】\n<document>\n${evalText}\n</document>${ideasSection}`,
  };

  return [system, user];
}
