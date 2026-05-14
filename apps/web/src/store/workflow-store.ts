import { create } from "zustand";

export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: "idle" | "uploading" | "queued" | "running" | "done" | "error";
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

export type ConnectingState =
  | { active: false }
  | { active: true; sourceNodeId: string; sourceModuleType: string; sourcePort: string; mouseX: number; mouseY: number };

interface WorkflowState {
  workflowId: string | null;
  connections: WorkflowConnection[];
  connecting: ConnectingState;
  pendingSnapshot: unknown;
  setPendingSnapshot: (snapshot: unknown) => void;
  setWorkflowId: (id: string) => void;
  addConnection: (conn: WorkflowConnection) => void;
  removeConnection: (id: string) => void;
  setConnections: (connections: WorkflowConnection[]) => void;
  startConnecting: (sourceNodeId: string, sourceModuleType: string, sourcePort: string, mouseX: number, mouseY: number) => void;
  updateConnectingMouse: (mouseX: number, mouseY: number) => void;
  cancelConnecting: () => void;
}

export const useWorkflowStore = create<WorkflowState>((set) => ({
  workflowId: null,
  connections: [],
  connecting: { active: false },
  pendingSnapshot: null,

  setPendingSnapshot: (snapshot) => set({ pendingSnapshot: snapshot }),

  setWorkflowId: (id) => set({ workflowId: id }),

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
