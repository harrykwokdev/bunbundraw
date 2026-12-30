import type { ExecuteRequest, SyncGraphInput } from "./validators";

type Edge = Pick<SyncGraphInput["connections"][number], "sourceNodeId" | "targetNodeId"> & { id?: string };

// Older canvases stored generation links as input edges. They carry no data.
export function isGenerationLink({ id, sourceNodeId, targetNodeId }: Edge) {
  if (id && id !== `${sourceNodeId}-to-${targetNodeId}`) return false;
  return targetNodeId.startsWith(`${sourceNodeId}-plan-`) ||
    targetNodeId.startsWith(`${sourceNodeId}-idea-`);
}

// Older plans linked only the root nodes to the planner. Recover ownership
// for the entire plan before removing those links or remapping IDs on import.
export function legacyPlanOwners(nodes: readonly { id: string; type: string }[], links: readonly Edge[]) {
  const owners = new Map<string, { _parentId: string; _planNodeId: string }>();
  const parents = new Set(links.filter(isGenerationLink).map((link) => link.sourceNodeId));
  for (const parent of nodes) {
    if (parent.type !== "planner" || !parents.has(parent.id)) continue;
    const prefix = `${parent.id}-plan-`;
    for (const node of nodes) {
      if (!node.id.startsWith(prefix) || node.type === "pdf-input") continue;
      const key = node.id.slice(prefix.length);
      if (key && !key.includes("-idea-")) owners.set(node.id, { _parentId: parent.id, _planNodeId: key });
    }
  }
  return owners;
}

// Explicit targets are constructed only by the runtime after approval. The HTTP
// execution schema still accepts only the three manual scope strings.
export type RunScope = NonNullable<ExecuteRequest["scope"]> | ReadonlySet<string>;
type GraphNode = Pick<NodeRecord, "id" | "type"> & {
  config: string | Record<string, unknown> | null;
  status: string | null;
  outputData: unknown;
};

export function hasResult(node: Pick<GraphNode, "outputData" | "status">) {
  const text = typeof node.outputData === "string" ? node.outputData.trim() : node.outputData;
  return node.status === "done" && !!text && text !== '""' && text !== "null";
}

function planStepKey(node: GraphNode, parentId: string): string | undefined {
  const config = typeof node.config === "string" ? JSON.parse(node.config || "{}") : node.config;
  if (config?._parentId === parentId && typeof config._planNodeId === "string") return config._planNodeId;
}

export function isPlanStep(node: GraphNode, parentId: string) {
  return planStepKey(node, parentId) !== undefined;
}

/** Shared by the run preview, credential selection and scheduler. */
export function executionGraph(
  startNodeId: string, connections: readonly Edge[], scope: RunScope = "branch", nodes: readonly GraphNode[] = [],
) {
  const upstream = new Map<string, string[]>();
  const downstream = new Map<string, string[]>();
  for (const edge of connections) {
    if (isGenerationLink(edge)) continue;
    const { sourceNodeId: from, targetNodeId: to } = edge;
    if (!upstream.has(to)) upstream.set(to, []);
    if (!downstream.has(from)) downstream.set(from, []);
    upstream.get(to)!.push(from);
    downstream.get(from)!.push(to);
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const targets = new Set([startNodeId]);
  if (typeof scope !== "string") {
    if (!scope.has(startNodeId)) throw new Error("执行范围未包含目标回答");
    for (const id of scope) {
      if (!byId.has(id)) throw new Error("确认的节点不存在");
      targets.add(id);
    }
  } else if (scope === "plan") {
    if (byId.get(startNodeId)?.type !== "planner") throw new Error("请选择规划器");
    targets.clear();
    // The editor's stacking order changes when selecting or moving a card.
    // Keep independent steps in planner order (n2 before n10), even on import.
    const steps: { key: string; id: string }[] = [];
    for (const node of nodes) {
      const key = planStepKey(node, startNodeId);
      if (node.type !== "planner" && key !== undefined) steps.push({ key, id: node.id });
    }
    steps.sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
    for (const step of steps) targets.add(step.id);
    if (!targets.size) throw new Error("请先生成计划");
  } else if (scope === "branch") {
    for (const id of targets) {
      for (const child of downstream.get(id) ?? []) targets.add(child);
    }
  }
  const reused = new Set<string>();
  const missing = new Set<string>();
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`检测到工作流连线存在环状依赖 (Cycle Detected)，涉及节点: ${id}`);
    }
    visiting.add(id);
    // A scoped run can read existing results or local inputs, but must never
    // silently re-run another model, web request or library write.
    const node = byId.get(id);
    if (scope !== "branch" && !targets.has(id) &&
      (typeof scope !== "string" || (node?.type !== "text-input" && node?.type !== "pdf-input"))) {
      if (node && hasResult(node)) reused.add(id);
      else missing.add(id);
    } else {
      for (const parent of upstream.get(id) ?? []) visit(parent);
    }
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  }
  for (const id of targets) visit(id);
  const outputs = [...targets].filter((id) => !downstream.get(id)?.some((next) => targets.has(next)));
  return { order, upstream, downstream, targets, outputs, reused, missing };
}

export type RunStatus = "success" | "partial" | "failed" | "cancelled";
export type NodeStatus = "idle" | "uploading" | "queued" | "running" | "done" | "error" | "cancelled" | "stale";

export interface NodeEvent {
  type: "node";
  nodeId: string;
  status: NodeStatus;
  errorMessage?: string;
  model?: string;
  cached?: boolean;
}

export interface RunSummary {
  status: RunStatus;
  completedNodeIds: string[];
  failedNodeIds: string[];
  blockedNodeIds: string[];
  error?: string;
}

export interface NodeRecord {
  id: string;
  workflowId: string;
  type: string;
  positionX: number;
  positionY: number;
  config: string | null;
  inputData: string | null;
  outputData: string | null;
  status: string | null;
  errorMessage: string | null;
}
