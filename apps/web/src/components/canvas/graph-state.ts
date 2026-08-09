import type { Editor, TLShapeId } from "tldraw";
import {
  useWorkflowStore,
  type WorkflowConnection,
} from "@/store/workflow-store";

function sameEdge(left: WorkflowConnection, right: WorkflowConnection) {
  return (
    left.sourceNodeId === right.sourceNodeId &&
    left.sourcePort === right.sourcePort &&
    left.targetNodeId === right.targetNodeId &&
    left.targetPort === right.targetPort
  );
}

export function addConnectionIfAbsent(connection: WorkflowConnection) {
  const store = useWorkflowStore.getState();
  if (store.connections.some((existing) => sameEdge(existing, connection))) {
    return false;
  }
  const downstream = new Map<string, string[]>();
  for (const existing of store.connections) {
    const targets = downstream.get(existing.sourceNodeId) ?? [];
    targets.push(existing.targetNodeId);
    downstream.set(existing.sourceNodeId, targets);
  }
  const queue = [connection.targetNodeId];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const nodeId = queue.pop()!;
    if (nodeId === connection.sourceNodeId) {
      store.setSaveStatus("error", "不能创建环形依赖");
      return false;
    }
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    queue.push(...(downstream.get(nodeId) ?? []));
  }
  store.addConnection(connection);
  return true;
}

export function invalidateDownstreamNodes(editor: Editor, sourceNodeId: string) {
  const connections = useWorkflowStore.getState().connections;
  const downstream = new Map<string, string[]>();
  for (const connection of connections) {
    const targets = downstream.get(connection.sourceNodeId) ?? [];
    targets.push(connection.targetNodeId);
    downstream.set(connection.sourceNodeId, targets);
  }

  const visited = new Set<string>();
  const queue = [...(downstream.get(sourceNodeId) ?? [])];
  while (queue.length > 0) {
    const nodeId = queue.pop()!;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    queue.push(...(downstream.get(nodeId) ?? []));

    const shapeId = nodeId as unknown as TLShapeId;
    const shape = editor.getShape(shapeId);
    if (!shape || (shape.type !== "data-node" && shape.type !== "function-node")) continue;
    editor.updateShape({
      id: shapeId,
      type: shape.type,
      props: { status: "idle", outputData: "", errorMessage: "" },
    });
  }
}

export function invalidateNodeAndDownstream(editor: Editor, nodeId: string) {
  const shapeId = nodeId as unknown as TLShapeId;
  const shape = editor.getShape(shapeId);
  if (shape && (shape.type === "data-node" || shape.type === "function-node")) {
    editor.updateShape({
      id: shapeId,
      type: shape.type,
      props: { status: "idle", outputData: "", errorMessage: "" },
    });
  }
  invalidateDownstreamNodes(editor, nodeId);
}
