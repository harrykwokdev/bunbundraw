export type PortDataType = 'file' | 'text' | 'ideas' | 'eval' | 'decision';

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
  requiresLLM: boolean;
  plannerHint?: string;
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
