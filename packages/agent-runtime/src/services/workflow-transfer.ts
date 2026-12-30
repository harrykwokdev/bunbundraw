import { eq } from "drizzle-orm";
import { connections, getDb, nodes, workflows } from "@researchflow/db";
import { isGenerationLink, legacyPlanOwners, type ImportWorkflowInput } from "@researchflow/shared";

function parseStoredJson(value: string | null): unknown {
  if (value === null) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export async function exportWorkflow(workflowId: string) {
  const db = await getDb();
  const [workflow] = await db
    .select()
    .from(workflows)
    .where(eq(workflows.id, workflowId));
  if (!workflow) return null;

  const workflowNodes = await db
    .select()
    .from(nodes)
    .where(eq(nodes.workflowId, workflowId));
  const workflowConnections = await db
    .select()
    .from(connections)
    .where(eq(connections.workflowId, workflowId));
  return {
    workflow: {
      name: workflow.name ?? "Untitled Workflow",
      canvasState: parseStoredJson(workflow.canvasState),
    },
    nodes: workflowNodes.map((node) => ({
      id: node.id,
      type: node.type,
      positionX: node.positionX,
      positionY: node.positionY,
      config: parseStoredJson(node.config),
      inputData: parseStoredJson(node.inputData),
      outputData: parseStoredJson(node.outputData),
      status: node.status ?? undefined,
      errorMessage: node.errorMessage,
    })),
    connections: workflowConnections.map((connection) => ({
        sourceNodeId: connection.sourceNodeId,
        sourcePort: connection.sourcePort,
        targetNodeId: connection.targetNodeId,
        targetPort: connection.targetPort,
      })),
  };
}

function remapCanvasIds(value: unknown, idMap: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return idMap.get(value) ?? value;
  if (Array.isArray(value)) {
    return value.map((item) => remapCanvasIds(item, idMap));
  }
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, child]) => [
      idMap.get(key) ?? key,
      remapCanvasIds(child, idMap),
    ]),
  );
}

export async function importWorkflow(input: ImportWorkflowInput) {
  const db = await getDb();
  const workflowId = crypto.randomUUID();
  const now = Date.now();
  const nodeIds = input.nodes.map(() => `shape:${crypto.randomUUID()}`);
  const idMap = new Map(
    input.nodes.map((node, index) => [node.id, nodeIds[index]]),
  );
  const owners = legacyPlanOwners(input.nodes, input.connections);
  const remappedCanvasState =
    input.workflow.canvasState === undefined
      ? undefined
      : remapCanvasIds(input.workflow.canvasState, idMap);

  db.transaction((transaction) => {
    transaction
      .insert(workflows)
      .values({
        id: workflowId,
        name: input.workflow.name ?? "Imported Workflow",
        canvasState:
          remappedCanvasState === undefined
            ? null
            : JSON.stringify(remappedCanvasState),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    input.nodes.forEach((node, index) => {
      const config: Record<string, unknown> = {
        ...owners.get(node.id),
        ...(node.config && typeof node.config === "object" ? node.config : {}),
      };
      if (typeof config._parentId === "string") {
        config._parentId = idMap.get(config._parentId);
      }
      if (typeof config._previousAnswerId === "string") {
        config._previousAnswerId = idMap.get(config._previousAnswerId);
      }
      if (Array.isArray(config._sourceIds)) {
        config._sourceIds = config._sourceIds.map((id) => idMap.get(id) ?? null);
      }
      transaction
        .insert(nodes)
        .values({
          id: nodeIds[index],
          workflowId,
          type: node.type,
          positionX: node.positionX,
          positionY: node.positionY,
          config: JSON.stringify(config),
          inputData:
            node.inputData === undefined ? null : JSON.stringify(node.inputData),
          outputData:
            node.outputData === undefined
              ? null
              : typeof node.outputData === "string"
                ? node.outputData
                : JSON.stringify(node.outputData),
          status: node.status ?? "idle",
          errorMessage: node.errorMessage ?? null,
        })
        .run();
    });

    for (const connection of input.connections) {
      if (isGenerationLink(connection)) continue;
      const sourceNodeId = idMap.get(connection.sourceNodeId);
      const targetNodeId = idMap.get(connection.targetNodeId);
      if (!sourceNodeId || !targetNodeId) continue;
      transaction
        .insert(connections)
        .values({
          id: crypto.randomUUID(),
          workflowId,
          sourceNodeId,
          sourcePort: connection.sourcePort,
          targetNodeId,
          targetPort: connection.targetPort,
        })
        .run();
    }
  });

  return workflowId;
}
