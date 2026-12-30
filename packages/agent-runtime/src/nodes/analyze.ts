import { defineNode } from "../contracts";
import { runResearch } from "../research";

export const analyzeNode = defineNode({
  type: "analyze",
  category: "function",
  requiresLLM: true,
  execute: runResearch,
});
