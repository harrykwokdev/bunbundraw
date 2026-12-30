import { describe, expect, it } from "bun:test";
import { aggregateInputs, truncateInputs } from "../src/aggregator";

describe("material selection and evidence budget", () => {
  it("leaves room for a short instruction and a second source after a long PDF", () => {
    const original = aggregateInputs([
      { nodeId: "p", nodeType: "pdf-input", data: JSON.stringify({ fileName: "paper.pdf", content: "文".repeat(1000) }) },
      { nodeId: "b", nodeType: "library-search", data: "other".repeat(100) },
      { nodeId: "t", nodeType: "text-input", data: "保留这条要求" },
    ]);
    const inputs = truncateInputs(original, 64);
    expect(inputs.map((i) => i.source)).toEqual(["p", "b", "t"]);
    expect(inputs[0].content).toStartWith("paper.pdf\n\n文");
    expect(inputs[1].content).toContain("other");
    expect(inputs[2].content).toBe("保留这条要求");
    expect(inputs.reduce((sum, i) => sum + i.content.length, 0)).toBeLessThanOrEqual(256);
    expect(original[0].content.length).toBeGreaterThan(1000);
  });

  it("preserves whole list entries where possible and never splits a surrogate pair", () => {
    const src = (content: string) => [{ source: "a", type: "text", content }];
    const list = truncateInputs(src(JSON.stringify(["abc", "def", "ghijkl"])), 4);
    expect(JSON.parse(list[0].content)).toEqual(["abc", "def"]);
    expect(truncateInputs(src("a🔎".repeat(100)), 11)[0].content).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});
