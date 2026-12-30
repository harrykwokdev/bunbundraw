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

// A downstream result cannot also be an input to the same step.
export function dependentIds(source: string, connections: WorkflowConnection[]) {
  const children = new Map<string, string[]>();
  for (const edge of connections) {
    const targets = children.get(edge.sourceNodeId) ?? [];
    targets.push(edge.targetNodeId);
    children.set(edge.sourceNodeId, targets);
  }
  const affected = new Set([source]);
  for (const id of affected) {
    for (const child of children.get(id) ?? []) affected.add(child);
  }
  return affected;
}

export function addConnectionIfAbsent(connection: WorkflowConnection) {
  const store = useWorkflowStore.getState();
  if (store.run?.status === "running") return false;
  if (store.connections.some((existing) => sameEdge(existing, connection))) return false;
  if (dependentIds(connection.targetNodeId, store.connections).has(connection.sourceNodeId)) {
    store.setSaveStatus("error", "不能创建环形依赖");
    return false;
  }
  store.addConnection(connection);
  return true;
}

function invalidateResult(editor: Editor, id: string) {
  const shape = editor.getShape(id as TLShapeId);
  if (!shape || (shape.type !== "data-node" && shape.type !== "function-node")) return;
  const { status, outputData } = shape.props;
  if (status === "stale" || (status === "idle" && !outputData && !shape.props.errorMessage)) return;
  // Keep a completed answer visible for comparison. Partial streams and
  // errors never become readable or reusable results after an edit.
  editor.updateShape({
    id: shape.id,
    type: shape.type,
    props: status === "done" && outputData
      ? { status: "stale", errorMessage: "" }
      : { status: "idle", outputData: "", errorMessage: "" },
  });
}

export function invalidateDownstreamNodes(editor: Editor, sourceNodeId: string) {
  const ids = dependentIds(sourceNodeId, useWorkflowStore.getState().connections);
  ids.delete(sourceNodeId);
  for (const id of ids) invalidateResult(editor, id);
}

export function invalidateNodeAndDownstream(editor: Editor, nodeId: string) {
  invalidateResult(editor, nodeId);
  invalidateDownstreamNodes(editor, nodeId);
}
