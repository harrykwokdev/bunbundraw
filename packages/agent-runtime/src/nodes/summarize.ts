import { defineNode } from "../contracts";
import { runResearch } from "../research";

export const summarizeNode = defineNode({
  type: "summarize",
  category: "function",
  requiresLLM: true,
  execute: runResearch,
});
