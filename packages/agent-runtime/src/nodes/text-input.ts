import { defineNode } from "../contracts";

export const textInputNode = defineNode({
  type: "text-input",
  category: "data",
  requiresLLM: false,
  async execute({ node }) {
    let text = "";
    try {
      const parsed = JSON.parse(node.inputData ?? "");
      text = typeof parsed === "string" ? parsed : typeof parsed?.text === "string" ? parsed.text : "";
    } catch {
      text = node.inputData ?? "";
    }
    if (!text.trim()) {
      throw new Error("文本内容为空，请先输入文本");
    }
    return { output: text };
  },
});
