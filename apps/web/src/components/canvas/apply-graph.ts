import type { Editor, TLShapeId } from "tldraw";
import { getModule, type NodeRecord } from "@researchflow/shared";

function isGenerated(config: string) {
  try {
    return typeof JSON.parse(config)?._parentId === "string";
  } catch {
    return false;
  }
}

// The snapshot also contains annotations and sizes. Execution
// results and generated nodes can be newer than the most recent snapshot.
export function applyRecords(editor: Editor, records: NodeRecord[], previousIds?: Set<string> | 'append') {
  const ids = new Set(records.map((node) => node.id));
  editor.store.mergeRemoteChanges(() => editor.run(() => {
    if (previousIds !== 'append') {
      for (const shape of editor.getCurrentPageShapes()) {
        if (shape.type !== "data-node" && shape.type !== "function-node") continue;
        if (ids.has(shape.id)) continue;
        if (previousIds?.has(shape.id) || isGenerated(shape.props.config)) editor.deleteShape(shape.id);
      }
    }
    for (const node of records) {
      const id = node.id as TLShapeId;
      const type = getModule(node.type).category === "function" ? "function-node" : "data-node";
      const shape = editor.getShape(id);
      const props = {
        moduleType: node.type, config: node.config || "{}",
        inputData: node.inputData ?? "", outputData: node.outputData ?? "",
        status: node.status || "idle", errorMessage: node.errorMessage ?? "",
      };
      if (shape?.type === type) {
        const position = isGenerated(props.config) ? { x: node.positionX, y: node.positionY } : {};
        editor.updateShape({ id, type, props, ...position });
      } else {
        if (shape) editor.deleteShape(id);
        editor.createShape({ id, type, x: node.positionX, y: node.positionY, props });
      }
    }
  }, { history: "ignore" }));
}

export function fitWorkflow(editor: Editor, nodeIds?: Set<string>, animate = true) {
  const shapes = editor.getCurrentPageShapes().filter((shape) =>
    (shape.type === "data-node" || shape.type === "function-node") && (!nodeIds || nodeIds.has(shape.id)));
  const boxes = shapes.map((shape) => editor.getShapePageBounds(shape)).filter((box) => box !== undefined);
  fitBoxes(editor, boxes, animate);
}

export function fitBoxes(editor: Editor, boxes: { minX: number; minY: number; maxX: number; maxY: number }[], animate = true) {
  if (!boxes.length) return;
  const left = Math.min(...boxes.map((box) => box.minX));
  const top = Math.min(...boxes.map((box) => box.minY));
  const width = Math.max(...boxes.map((box) => box.maxX)) - left;
  const height = Math.max(...boxes.map((box) => box.maxY)) - top;
  const viewport = editor.getViewportScreenBounds();
  // Leave space for the node palette on the left, status and tldraw controls.
  const palette = editor.getContainer().querySelector<HTMLElement>('[data-toolbar]');
  const gutter = Math.min((palette?.offsetWidth ?? 156) + 24, viewport.w * 0.35);
  const z = Math.max(0.1, Math.min(1, (viewport.w - gutter - 54) / width, (viewport.h - 230) / height));
  editor.setCamera({
    x: (viewport.w + gutter) / (2 * z) - left - width / 2,
    y: viewport.h / (2 * z) - top - height / 2,
    z,
  }, animate ? { animation: { duration: 220 } } : {});
}
