import { isGenerationLink, legacyPlanOwners, type NodeRecord } from "@researchflow/shared";
import type { WorkflowConnection } from "@/store/workflow-store";

export interface WorkflowSummary {
  id: string;
  name: string;
  createdAt: number | null;
  updatedAt: number | null;
}

export interface WorkflowBundle {
  id: string;
  revision: number;
  name: string;
  snapshot: unknown | null;
  nodes?: NodeRecord[];
  connections: WorkflowConnection[];
}

export interface WorkflowFlushRequest {
  handled: boolean;
  resolve: () => void;
  reject: (error: unknown) => void;
}

export function flushActiveWorkflow(): Promise<void> {
  return new Promise((resolve, reject) => {
    const detail: WorkflowFlushRequest = { handled: false, resolve, reject };
    window.dispatchEvent(new CustomEvent("researchflow-save-now", { detail }));
    if (!detail.handled) resolve();
  });
}

async function readJson(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || fallback);
  }
  return body;
}

export async function listWorkflows(): Promise<WorkflowSummary[]> {
  const response = await fetch("/api/workflows");
  const body = await readJson(response, "加载工作流列表失败");
  return Array.isArray(body) ? body : [];
}

export async function loadGraph(id: string, expectedRevision?: number) {
  const response = await fetch(`/api/workflows/${encodeURIComponent(id)}/graph`);
  const { workflow, nodes, connections }: {
    workflow: { id: string; name: string; revision: number; canvasState: string | null };
    nodes: NodeRecord[]; connections: WorkflowConnection[];
  } = await readJson(response, "加载画布失败");
  if (!Array.isArray(nodes) || !Array.isArray(connections)) throw new Error("工作流数据不完整");
  if (expectedRevision !== undefined && workflow.revision !== expectedRevision) throw new Error("分支版本已改变");
  const owners = legacyPlanOwners(nodes, connections);
  for (const node of nodes) {
    const owner = owners.get(node.id);
    if (owner) node.config = JSON.stringify({ ...owner, ...JSON.parse(node.config || "{}") });
  }
  return { workflow, nodes, connections: connections.filter((edge) => !isGenerationLink(edge)) };
}

export async function loadWorkflow(id: string): Promise<WorkflowBundle> {
  const { workflow, ...graph } = await loadGraph(id);
  let snapshot: unknown | null = null;
  if (workflow.canvasState) {
    try {
      snapshot =
        typeof workflow.canvasState === "string"
          ? JSON.parse(workflow.canvasState)
          : workflow.canvasState;
    } catch {
      throw new Error("工作流画布数据损坏，已停止加载以保护现有数据");
    }
  }

  return { id: workflow.id, revision: workflow.revision, name: workflow.name || "未命名工作流", snapshot, ...graph };
}

export async function createWorkflow(name = "新建工作流"): Promise<WorkflowBundle> {
  const response = await fetch("/api/workflows", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const workflow = await readJson(response, "创建工作流失败");
  return {
    id: workflow.id,
    revision: workflow.revision,
    name: workflow.name || name,
    snapshot: null,
    connections: [],
  };
}
