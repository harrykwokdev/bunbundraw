import { create } from "zustand";

export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: "idle" | "uploading" | "queued" | "running" | "done" | "error" | "cancelled";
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

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface PendingWorkflowSnapshot {
  workflowId: string;
  snapshot: unknown | null;
}

export type ConnectingState =
  | { active: false }
  | { active: true; sourceNodeId: string; sourceModuleType: string; sourcePort: string; mouseX: number; mouseY: number };

interface WorkflowState {
  workflowId: string | null;
  workflowName: string;
  connections: WorkflowConnection[];
  connecting: ConnectingState;
  pendingSnapshot: PendingWorkflowSnapshot | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  activateWorkflow: (input: {
    id: string;
    name: string;
    snapshot: unknown | null;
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
  workflowId: null,
  workflowName: "",
  connections: [],
  connecting: { active: false },
  pendingSnapshot: null,
  saveStatus: "idle",
  saveError: null,

  setPendingSnapshot: (snapshot) => set({ pendingSnapshot: snapshot }),

  setWorkflowId: (id) => set({ workflowId: id }),

  activateWorkflow: ({ id, name, snapshot, connections }) =>
    set({
      workflowId: id,
      workflowName: name,
      connections,
      connecting: { active: false },
      pendingSnapshot: { workflowId: id, snapshot },
      saveStatus: "idle",
      saveError: null,
    }),

  clearWorkflow: () =>
    set({
      workflowId: null,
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
