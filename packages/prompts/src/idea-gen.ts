import { DEFAULT_SYSTEM_PROMPTS, type ChatMessage } from '@researchflow/shared';

export interface InputItem {
  type: string;
  source: string;
  content: string;
}

export interface IdeaSlot {
  style: string;
}

const DEFAULT_SLOTS: IdeaSlot[] = [
  { style: '基础理论' },
  { style: '应用研究' },
  { style: '跨学科创新' },
];

export function buildIdeaGenPrompt(
  inputs: InputItem[],
  ideaSlots?: IdeaSlot[],
  focus?: string,
  customSystemPrompt?: string,
): ChatMessage[] {
  const slots = ideaSlots && ideaSlots.length > 0 ? ideaSlots : DEFAULT_SLOTS;

  const styleInstructions = slots
    .map((slot, i) => `研究方向 ${i + 1}：请从「${slot.style}」的角度提出一个研究方向`)
    .join('\n');

  const system: ChatMessage = {
    role: 'system',
    content: customSystemPrompt || DEFAULT_SYSTEM_PROMPTS['idea-gen'],
  };

  const formattedInputs = inputs
    .map(
      (item, i) =>
        `【材料 ${i + 1}】类型: ${item.type}\n来源: ${item.source}\n内容:\n<document>\n${item.content}\n</document>`,
    )
    .join('\n\n---\n\n');

  const focusInstruction = focus
    ? `\n\n请重点关注以下领域或方向：${focus}`
    : '';

  const user: ChatMessage = {
    role: 'user',
    content: `基于以下科研材料，请生成 ${slots.length} 个研究方向。每个方向的具体要求如下：\n\n${styleInstructions}\n${focusInstruction}\n\n${formattedInputs}`,
  };

  return [system, user];
}
