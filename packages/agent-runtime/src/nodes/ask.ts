import { defineNode } from "../contracts";
import { runResearch } from "../research";

export const askNode = defineNode({
  type: "ask",
  category: "function",
  requiresLLM: true,
  execute: runResearch,
});
