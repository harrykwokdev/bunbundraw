import { modelConnection, readyModel, executionGraph, getModule, type ExecuteRequest, type RunScope } from '@researchflow/shared';
import type { AppSettings } from '../store/settings-store';
import type { WorkflowNode, WorkflowConnection } from '../store/workflow-store';

export class NodeSetupError extends Error {
  constructor(readonly nodeId: string, message: string) {
    super(message);
  }
}

export function planRun(
  workflowId: string,
  nodeId: string,
  nodes: WorkflowNode[],
  connections: WorkflowConnection[],
  settings: AppSettings,
  scope: RunScope = 'branch',
) {
  if (typeof scope !== 'string') throw new Error('请通过继续研究确认提案');
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const { order, reused, missing } = executionGraph(nodeId, connections, scope, nodes);
  const modelsByNode: NonNullable<ExecuteRequest['modelsByNode']> = {};
  for (const id of order) {
    const node = byId.get(id);
    if (!node) throw new NodeSetupError(id, '节点已不存在，请检查连线');
    const mod = getModule(node.type);
    if (missing.has(id)) throw new NodeSetupError(id, `请先运行「${node.config._label || mod.label}」，为本次运行准备材料`);
    if (reused.has(id)) continue;
    if (!mod.requiresLLM) continue;
    const resolve = (configId: unknown, label: string) => {
      const model = settings.configs.find((entry) => entry.id === configId);
      if (!model || !readyModel(model)) {
        throw new NodeSetupError(id, `请为${label}选择可用模型，并检查模型名称和 API Key`);
      }
      const binding = modelConnection(model);
      if (configId === node.config._llmConfigId && typeof node.config._modelVersion === 'string' &&
          node.config._modelVersion.trim() && !node.config.ideaSlots) {
        binding.model = node.config._modelVersion.trim();
      }
      return binding;
    };
    const slots = node.config.ideaSlots;
    if (node.type === 'idea-gen' && Array.isArray(slots) && slots.length) {
      modelsByNode[id] = {
        slots: Object.fromEntries(slots.map((slot, i) =>
          [i, resolve(slot?.llmConfigId, `Idea #${i + 1}`)])),
      };
    } else {
      modelsByNode[id] = { llm: resolve(node.config._llmConfigId, `「${mod.label}」`) };
    }
  }
  const request: ExecuteRequest = {
    workflowId, nodeId, scope, runId: crypto.randomUUID(), modelsByNode, customPrompts: settings.promptTemplates,
  };
  return { request, order };
}
