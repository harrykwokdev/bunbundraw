import { DEFAULT_SYSTEM_PROMPTS, type ChatMessage } from '@researchflow/shared';

export interface InputItem {
  type: string;
  source: string;
  content: string;
}

export function buildSummarizePrompt(inputs: InputItem[], customSystemPrompt?: string): ChatMessage[] {
  const system: ChatMessage = {
    role: 'system',
    content: customSystemPrompt || DEFAULT_SYSTEM_PROMPTS.summarize,
  };

  const formattedInputs = inputs
    .map(
      (item, i) =>
        `【材料 ${i + 1}】类型: ${item.type}\n来源: ${item.source}\n内容:\n<document>\n${item.content}\n</document>`,
    )
    .join('\n\n---\n\n');

  const user: ChatMessage = {
    role: 'user',
    content: `请对以下科研材料进行综合文献综述：\n\n${formattedInputs}`,
  };

  return [system, user];
}
