import { ModuleDefinition } from './types';

const MODULES: Record<string, ModuleDefinition> = {
  'pdf-input': {
    type: 'pdf-input',
    label: 'PDF 论文',
    icon: '📄',
    category: 'data',
    color: '#3b82f6',
    description: '上传 PDF 文件',
    inputs: [],
    outputs: [{ name: 'out', dataType: 'file', direction: 'output' }],
    acceptedInputTypes: [],
    outputType: 'file',
  },
  'text-input': {
    type: 'text-input',
    label: '文本',
    icon: '📝',
    category: 'data',
    color: '#3b82f6',
    description: '输入文本内容',
    inputs: [],
    outputs: [{ name: 'out', dataType: 'text', direction: 'output' }],
    acceptedInputTypes: [],
    outputType: 'text',
  },
  'image-input': {
    type: 'image-input',
    label: '图片',
    icon: '🖼️',
    category: 'data',
    color: '#3b82f6',
    description: '上传图片',
    inputs: [],
    outputs: [{ name: 'out', dataType: 'image', direction: 'output' }],
    acceptedInputTypes: [],
    outputType: 'image',
  },
  analyze: {
    type: 'analyze',
    label: '分析',
    icon: '🔍',
    category: 'function',
    color: '#7c3aed',
    description: '深度解读输入内容',
    inputs: [{ name: 'in', dataType: 'text', direction: 'input' }],
    outputs: [{ name: 'out', dataType: 'text', direction: 'output' }],
    acceptedInputTypes: ['file', 'text', 'image'],
    outputType: 'text',
  },
  summarize: {
    type: 'summarize',
    label: '总结',
    icon: '📋',
    category: 'function',
    color: '#2563eb',
    description: '归纳提炼输入内容',
    inputs: [{ name: 'in', dataType: 'text', direction: 'input' }],
    outputs: [{ name: 'out', dataType: 'text', direction: 'output' }],
    acceptedInputTypes: ['file', 'text', 'image'],
    outputType: 'text',
  },
  'idea-gen': {
    type: 'idea-gen',
    label: '生成 Idea',
    icon: '💡',
    category: 'function',
    color: '#f59e0b',
    description: '基于输入提出研究方向',
    inputs: [{ name: 'in', dataType: 'ideas', direction: 'input' }],
    outputs: [{ name: 'out', dataType: 'ideas', direction: 'output' }],
    acceptedInputTypes: ['file', 'text', 'image', 'ideas'],
    outputType: 'ideas',
  },
  evaluate: {
    type: 'evaluate',
    label: '评估',
    icon: '📊',
    category: 'function',
    color: '#22c55e',
    description: '多维度打分评估',
    inputs: [{ name: 'in', dataType: 'eval', direction: 'input' }],
    outputs: [{ name: 'out', dataType: 'eval', direction: 'output' }],
    acceptedInputTypes: ['text', 'ideas', 'eval'],
    outputType: 'eval',
  },
  decide: {
    type: 'decide',
    label: '决策',
    icon: '✅',
    category: 'function',
    color: '#ec4899',
    description: '汇总输出最终结论',
    inputs: [{ name: 'in', dataType: 'eval', direction: 'input' }],
    outputs: [],
    acceptedInputTypes: ['text', 'ideas', 'eval'],
    outputType: null,
  },
  ask: {
    type: 'ask',
    label: '回答',
    icon: '💬',
    category: 'function',
    color: '#0891b2',
    description: '基于输入内容回答问题',
    inputs: [{ name: 'in', dataType: 'text', direction: 'input' }],
    outputs: [{ name: 'out', dataType: 'text', direction: 'output' }],
    acceptedInputTypes: ['file', 'text', 'image', 'ideas', 'eval'],
    outputType: 'text',
  },
};

export function getModule(type: string): ModuleDefinition {
  const mod = MODULES[type];
  if (!mod) throw new Error(`Unknown module type: ${type}`);
  return mod;
}

export function getAllModules(): ModuleDefinition[] {
  return Object.values(MODULES);
}

export function getModulesByCategory(category: 'data' | 'function'): ModuleDefinition[] {
  return Object.values(MODULES).filter((m) => m.category === category);
}
