import type { NodeStatus, NodeRecord, RunStatus, RunScope } from "@researchflow/shared";
import { create } from "zustand";

export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: NodeStatus;
  inputData: unknown;
  outputData: unknown;
  config: Record<string, unknown>;
  errorMessage?: string;
}

export interface WorkflowConnection {
  id: string;
  sourceNodeId: string;
  sourcePort: string;
  targetNodeId: string;
  targetPort: string;
}

export interface RunNotice {
  declinedBeforeStart?: boolean;
  scope?: RunScope;
  generatedPlan?: boolean;
  startId?: string;
  activeId?: string;
  activeLabel?: string;
  status: RunStatus | "running";
  total: number;
  completed: number;
  cached: number;
  failed: number;
  blocked: number;
  message?: string;
  focusId?: string;
}

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface PendingWorkflowSnapshot {
  workflowId: string;
  nodes?: NodeRecord[];
  snapshot: unknown | null;
}

export type ConnectingState =
  | { active: false }
  | { active: true; sourceNodeId: string; sourceModuleType: string; sourcePort: string; mouseX: number; mouseY: number };

interface WorkflowState {
  run: RunNotice | null;
  setRun: (run: RunNotice | null) => void;
  workflowId: string | null;
  revision: number;
  workflowName: string;
  connections: WorkflowConnection[];
  connecting: ConnectingState;
  pendingSnapshot: PendingWorkflowSnapshot | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  activateWorkflow: (input: {
    id: string;
    revision?: number;
    name: string;
    snapshot: unknown | null;
    nodes?: NodeRecord[];
    connections: WorkflowConnection[];
  }) => void;
  clearWorkflow: () => void;
  setPendingSnapshot: (snapshot: PendingWorkflowSnapshot | null) => void;
  setWorkflowId: (id: string) => void;
  setSaveStatus: (status: SaveStatus, error?: string | null) => void;
  addConnection: (conn: WorkflowConnection) => void;
  removeConnection: (id: string) => void;
  setConnections: (connections: WorkflowConnection[]) => void;
  startConnecting: (sourceNodeId: string, sourceModuleType: string, sourcePort: string, mouseX: number, mouseY: number) => void;
  updateConnectingMouse: (mouseX: number, mouseY: number) => void;
  cancelConnecting: () => void;
}

export const useWorkflowStore = create<WorkflowState>((set) => ({
  run: null,
  setRun: (run) => set({ run }),
  workflowId: null,
  revision: 0,
  workflowName: "",
  connections: [],
  connecting: { active: false },
  pendingSnapshot: null,
  saveStatus: "idle",
  saveError: null,

  setPendingSnapshot: (snapshot) => set({ pendingSnapshot: snapshot }),

  setWorkflowId: (id) => set({ workflowId: id }),

  activateWorkflow: ({ id, revision = 0, name, snapshot, nodes, connections }) =>
    set({
      run: null,
      workflowId: id,
      revision,
      workflowName: name,
      connections,
      connecting: { active: false },
      pendingSnapshot: { workflowId: id, snapshot, nodes },
      saveStatus: "idle",
      saveError: null,
    }),

  clearWorkflow: () =>
    set({
      run: null,
      workflowId: null,
      revision: 0,
      workflowName: "",
      connections: [],
      connecting: { active: false },
      pendingSnapshot: null,
      saveStatus: "idle",
      saveError: null,
    }),

  setSaveStatus: (saveStatus, error = null) =>
    set({ saveStatus, saveError: error }),

  addConnection: (conn) =>
    set((state) => ({ connections: [...state.connections, conn] })),

  removeConnection: (id) =>
    set((state) => ({
      connections: state.connections.filter((c) => c.id !== id),
    })),

  setConnections: (connections) => set({ connections }),

  startConnecting: (sourceNodeId, sourceModuleType, sourcePort, mouseX, mouseY) =>
    set({ connecting: { active: true, sourceNodeId, sourceModuleType, sourcePort, mouseX, mouseY } }),

  updateConnectingMouse: (mouseX, mouseY) =>
    set((state) => {
      if (!state.connecting.active) return state;
      return { connecting: { ...state.connecting, mouseX, mouseY } };
    }),

  cancelConnecting: () => set({ connecting: { active: false } }),
}));
