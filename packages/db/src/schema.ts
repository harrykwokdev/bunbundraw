import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const workflows = sqliteTable("workflows", {
  id: text("id").primaryKey(),
  name: text("name").default("Untitled Workflow"),
  createdAt: integer("created_at"),
  updatedAt: integer("updated_at"),
  canvasState: text("canvas_state"),
});

export const nodes = sqliteTable("nodes", {
  id: text("id").primaryKey(),
  workflowId: text("workflow_id")
    .notNull()
    .references(() => workflows.id),
  type: text("type").notNull(),
  positionX: real("position_x").notNull(),
  positionY: real("position_y").notNull(),
  config: text("config"),
  inputData: text("input_data"),
  outputData: text("output_data"),
  status: text("status").default("idle"),
  errorMessage: text("error_message"),
});

export const connections = sqliteTable("connections", {
  id: text("id").primaryKey(),
  workflowId: text("workflow_id")
    .notNull()
    .references(() => workflows.id),
  sourceNodeId: text("source_node_id")
    .notNull()
    .references(() => nodes.id),
  sourcePort: text("source_port").notNull(),
  targetNodeId: text("target_node_id")
    .notNull()
    .references(() => nodes.id),
  targetPort: text("target_port").notNull(),
});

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
export const libraryItems = sqliteTable("library_items", {
  id: text("id").primaryKey(),
  workflowId: text("workflow_id"),
  source: text("source").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  tags: text("tags").default("[]"),
  metadata: text("metadata"),
  createdAt: integer("created_at"),
});

export const files = sqliteTable("files", {
  id: text("id").primaryKey(),
  nodeId: text("node_id").references(() => nodes.id),
  fileName: text("file_name").notNull(),
  filePath: text("file_path").notNull(),
  fileType: text("file_type").notNull(),
  extractedText: text("extracted_text"),
  metadata: text("metadata"),
});
