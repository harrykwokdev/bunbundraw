import { defineNode } from "../contracts";

export const imageInputNode = defineNode({
  type: "image-input",
  category: "data",
  requiresLLM: false,
  async execute({ node }) {
    return { output: node.inputData ?? "" };
  },
});
