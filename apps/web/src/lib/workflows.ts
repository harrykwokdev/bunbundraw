import type { WorkflowConnection } from "@/store/workflow-store";

export interface WorkflowSummary {
  id: string;
  name: string;
  createdAt: number | null;
  updatedAt: number | null;
}

export interface WorkflowBundle {
  id: string;
  name: string;
  snapshot: unknown | null;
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

export async function loadWorkflow(id: string): Promise<WorkflowBundle> {
  const [workflowResponse, connectionsResponse] = await Promise.all([
    fetch(`/api/workflows/${id}`),
    fetch(`/api/connections?workflowId=${encodeURIComponent(id)}`),
  ]);
  const workflow = await readJson(workflowResponse, "加载工作流失败");
  const rawConnections = await readJson(connectionsResponse, "加载工作流连线失败");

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

  const connections: WorkflowConnection[] = Array.isArray(rawConnections)
    ? rawConnections.map((connection: Record<string, unknown>) => ({
        id: connection.id as string,
        sourceNodeId: connection.sourceNodeId as string,
        sourcePort: connection.sourcePort as string,
        targetNodeId: connection.targetNodeId as string,
        targetPort: connection.targetPort as string,
      }))
    : [];

  return {
    id: workflow.id,
    name: workflow.name || "未命名工作流",
    snapshot,
    connections,
  };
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
    name: workflow.name || name,
    snapshot: null,
    connections: [],
  };
}
