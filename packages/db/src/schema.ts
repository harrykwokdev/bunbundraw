import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const workflows = sqliteTable(
  "workflows",
  {
    id: text("id").primaryKey(),
    name: text("name").default("Untitled Workflow"),
    createdAt: integer("created_at"),
    updatedAt: integer("updated_at"),
    canvasState: text("canvas_state"),
    revision: integer("revision").notNull().default(0),
  },
  (table) => [index("workflows_updated_at_idx").on(table.updatedAt)],
);

export const researchProposals = sqliteTable(
  "research_proposals",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "used", "declined", "expired"] }).notNull(),
    manifest: text("manifest").notNull(),
    createdAt: integer("created_at").notNull(),
    consumedAt: integer("consumed_at"),
    runId: text("run_id"),
  },
  table => [index("research_proposals_workflow_idx").on(table.workflowId)],
);

// One bounded journal per diagnosis, never streamed output or credentials.
export const researchRounds = sqliteTable("research_rounds", {
  id: text("id").primaryKey(),
  workflowId: text("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
  originalId: text("original_id").notNull(),
  answerId: text("answer_id"),
  createdAt: integer("created_at").notNull(),
  endedAt: integer("ended_at"),
  state: text("state", { enum: ["diagnosing", "waiting", "running", "closed"] }).notNull(),
  journal: text("journal").notNull(),
}, table => [index("research_rounds_workflow_idx").on(table.workflowId, table.originalId, table.createdAt)]);

export const nodes = sqliteTable(
  "nodes",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    positionX: real("position_x").notNull(),
    positionY: real("position_y").notNull(),
    config: text("config"),
    inputData: text("input_data"),
    outputData: text("output_data"),
    status: text("status").default("idle"),
    errorMessage: text("error_message"),
  },
  (table) => [index("nodes_workflow_id_idx").on(table.workflowId)],
);

export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    sourceNodeId: text("source_node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    sourcePort: text("source_port").notNull(),
    targetNodeId: text("target_node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    targetPort: text("target_port").notNull(),
  },
  (table) => [
    index("connections_workflow_id_idx").on(table.workflowId),
    index("connections_source_node_id_idx").on(table.sourceNodeId),
    index("connections_target_node_id_idx").on(table.targetNodeId),
    uniqueIndex("connections_unique_edge_idx").on(
      table.workflowId,
      table.sourceNodeId,
      table.sourcePort,
      table.targetNodeId,
      table.targetPort,
    ),
  ],
);

/**
 * Cross-workflow knowledge library.
 *
 * Items are typically papers, web pages, or LLM outputs that the user
 * wants to retain and reuse across sessions. `source` records where the
 * item came from (`arxiv:2401.12345`, `url:https://...`, `node:<id>`).
 * `tags` is a JSON-encoded string[] for cheap filtering without joins.
 * `workflowId` is intentionally nullable — items can outlive the workflow
 * that produced them, which is the whole point of a library.
 */
export const libraryItems = sqliteTable(
  "library_items",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id"),
    source: text("source").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    tags: text("tags").default("[]"),
    metadata: text("metadata"),
    createdAt: integer("created_at"),
  },
  (table) => [
    index("library_items_source_idx").on(table.source),
    index("library_items_workflow_id_idx").on(table.workflowId),
    index("library_items_created_at_idx").on(table.createdAt),
  ],
);

export const files = sqliteTable(
  "files",
  {
    id: text("id").primaryKey(),
    nodeId: text("node_id").references(() => nodes.id, {
      onDelete: "cascade",
    }),
    fileName: text("file_name").notNull(),
    filePath: text("file_path").notNull(),
    fileType: text("file_type").notNull(),
    extractedText: text("extracted_text"),
    metadata: text("metadata"),
  },
  (table) => [index("files_node_id_idx").on(table.nodeId)],
);
