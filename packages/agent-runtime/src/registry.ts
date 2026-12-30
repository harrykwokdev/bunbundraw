import { getAllModules, getModule } from "@researchflow/shared";
import type { NodeExecutor } from "./contracts";
import { textInputNode } from "./nodes/text-input";
import { pdfInputNode } from "./nodes/pdf-input";
import { analyzeNode } from "./nodes/analyze";
import { summarizeNode } from "./nodes/summarize";
import { evaluateNode } from "./nodes/evaluate";
import { decideNode } from "./nodes/decide";
import { askNode } from "./nodes/ask";
import { ideaGenNode } from "./nodes/idea-gen";
import { arxivSearchNode } from "./nodes/arxiv-search";
import { webFetchNode } from "./nodes/web-fetch";
import { plannerNode } from "./nodes/planner";
import { librarySaveNode } from "./nodes/library-save";
import { librarySearchNode } from "./nodes/library-search";
import { criticNode } from "./nodes/critic";
import { refineNode } from "./nodes/refine";

const ALL: NodeExecutor[] = [
  textInputNode,
  pdfInputNode,
  arxivSearchNode,
  webFetchNode,
  analyzeNode,
  summarizeNode,
  evaluateNode,
  decideNode,
  askNode,
  ideaGenNode,
  plannerNode,
  librarySaveNode,
  librarySearchNode,
  criticNode,
  refineNode,
];

for (const executor of ALL) {
  const mod = getModule(executor.type);
  if (mod.requiresLLM !== executor.requiresLLM || mod.category !== executor.category) {
    throw new Error(`节点定义不一致: ${executor.type}`);
  }
}

export const NODE_REGISTRY: ReadonlyMap<string, NodeExecutor> = new Map(
  ALL.map((n) => [n.type, n]),
);

if (NODE_REGISTRY.size !== ALL.length) throw new Error("执行器重复注册");
for (const mod of getAllModules()) {
  if (!NODE_REGISTRY.has(mod.type)) throw new Error(`缺少节点执行器: ${mod.type}`);
}

export function getNodeExecutor(type: string): NodeExecutor {
  const exec = NODE_REGISTRY.get(type);
  if (!exec) throw new Error(`Unknown node type: ${type}`);
  return exec;
}

export function isDataNodeType(type: string): boolean {
  return NODE_REGISTRY.get(type)?.category === "data";
}
