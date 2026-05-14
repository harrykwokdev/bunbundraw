import type { NodeExecutor } from "./contracts";
import { textInputNode } from "./nodes/text-input";
import { imageInputNode } from "./nodes/image-input";
import { pdfInputNode } from "./nodes/pdf-input";
import { analyzeNode } from "./nodes/analyze";
import { summarizeNode } from "./nodes/summarize";
import { evaluateNode } from "./nodes/evaluate";
import { decideNode } from "./nodes/decide";
import { askNode } from "./nodes/ask";
import { ideaGenNode } from "./nodes/idea-gen";

const ALL: NodeExecutor[] = [
  textInputNode,
  imageInputNode,
  pdfInputNode,
  analyzeNode,
  summarizeNode,
  evaluateNode,
  decideNode,
  askNode,
  ideaGenNode,
];

export const NODE_REGISTRY: ReadonlyMap<string, NodeExecutor> = new Map(
  ALL.map((n) => [n.type, n]),
);

export function getNodeExecutor(type: string): NodeExecutor {
  const exec = NODE_REGISTRY.get(type);
  if (!exec) throw new Error(`Unknown node type: ${type}`);
  return exec;
}

export function isDataNodeType(type: string): boolean {
  return NODE_REGISTRY.get(type)?.category === "data";
}
