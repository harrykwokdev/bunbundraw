export type PortDataType = 'file' | 'text' | 'image' | 'ideas' | 'eval';

export interface PortDefinition {
  name: string;
  dataType: PortDataType;
  direction: 'input' | 'output';
}

export interface ModuleDefinition {
  type: string;
  label: string;
  icon: string;
  category: 'data' | 'function';
  color: string;
  description: string;
  inputs: PortDefinition[];
  outputs: PortDefinition[];
  acceptedInputTypes: PortDataType[];
  outputType: PortDataType | null;
  configurable?: {
    field: string;
    label: string;
    type: 'number' | 'text' | 'select';
    default?: unknown;
    options?: { label: string; value: unknown }[];
  }[];
}

export const COMPATIBILITY_MATRIX: Record<string, PortDataType[]> = {
  analyze: ['file', 'text', 'image'],
  summarize: ['file', 'text', 'image'],
  'idea-gen': ['file', 'text', 'image', 'ideas'],
  evaluate: ['text', 'ideas', 'eval'],
  decide: ['text', 'ideas', 'eval'],
  ask: ['file', 'text', 'image', 'ideas', 'eval'],
  'library-save': ['file', 'text', 'image', 'ideas', 'eval'],
  critic: ['file', 'text', 'image', 'ideas', 'eval'],
  refine: ['file', 'text', 'image', 'ideas', 'eval'],
};

export function canConnect(
  sourceOutputType: PortDataType,
  targetModuleType: string
): boolean {
  const accepted = COMPATIBILITY_MATRIX[targetModuleType];
  if (!accepted) return false;
  return accepted.includes(sourceOutputType);
}
