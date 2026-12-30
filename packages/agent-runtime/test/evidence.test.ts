import { describe, expect, it } from "bun:test";
import { citationIds, researchMaterials, traceEvidence } from "@researchflow/shared";
import { separateEvidence } from "../src/research";
import { arxivIds } from "../src/nodes/arxiv-search";

const search = { nodeId: "papers", nodeType: "arxiv-search", data:
  "# arXiv 检索：X\n\n## 1. A study\n**链接**: https://arxiv.org/abs/2004.04906v3\n\nThe first finding is narrow.\n" +
  "## 2. B study\n**链接**: https://arxiv.org/abs/2104.08663v4\n\nSecond result was not consistent." };

describe("traceable evidence", () => {
  it("distinguishes papers from the same node and separates derived results", () => {
    const { items } = researchMaterials([search, { nodeId: "review", nodeType: "summarize", data: "Earlier notes [1]" }], "");
    expect(items.map((i) => i.kind)).toEqual(["arXiv 摘要", "arXiv 摘要", "上游模型输出"]);
    expect(items[1].url).toBe("https://arxiv.org/abs/2104.08663v4");
    expect(items[0].content).not.toContain("Second result");
    expect(items[1].source).toBe(items[0].source);
  });

  it("checks quoted spans within the cited paper and flags fabricated references", () => {
    const { items } = researchMaterials([search], "");
    const trace = traceEvidence(items, 0, "First [1], second [2], invalid [0][7].", [
      { id: 1, quote: "The first\nfinding" },
      { id: 2, quote: "The first finding" },
      { id: 2, quote: "Second result was consistent" },
      { id: 1, quote: "The first finding" },
    ]);
    expect(trace.quotes).toEqual([{ id: 1, quote: "The first finding" }]);
    expect(trace.rejected.sort()).toEqual([0, 2, 7]);
    expect(citationIds("[2][2] [3](https://example.org)")).toEqual([2]);
  });

  it("preserves exact PDF page numbers, budgets for another source, and never guesses pages", () => {
    const pages = Array.from({ length: 48 }, (_, i) => ("page " + i + (i === 44 ? " retrieval" : " contents")).repeat(140));
    let offset = 0;
    const pageOffsets = pages.map((page) => { const start = offset; offset += page.length + 2; return start; });
    const pdf = { nodeId: "doc", nodeType: "pdf-input", data: JSON.stringify({ fileName: "X.pdf", content: pages.join("\n\n"), pageOffsets }) };
    const { items, omitted } = researchMaterials([pdf, search], "retrieval");
    expect(omitted).toBe(26);
    expect(items.some((i) => i.page === 45 && i.content.includes("retrieval"))).toBe(true);
    expect(items.filter((i) => i.kind === "arXiv 摘要")).toHaveLength(2);
    expect(items.reduce((sum, item) => sum + item.content.length, 0)).toBeLessThanOrEqual(32000);
    expect(researchMaterials([{ ...pdf, data: "old pdf text" }], "").items[0].page).toBeUndefined();
  });

  it("separates structured and markdown citation metadata, even if the proposed list is malformed", () => {
    const evidence = [{ id: 1, quote: "a short quotation" }];
    expect(separateEvidence("Result [1]\n<evidence>" + JSON.stringify(evidence) + "</evidence>", true))
      .toEqual({ output: "Result [1]", proposed: evidence });
    expect(separateEvidence('{"synthesis":"x","evidence":[]}', false)).toEqual({ output: '{"synthesis":"x"}', proposed: [] });
    expect(separateEvidence("Answer\n<evidence>bad", true).output).toBe("Answer");
  });

  it("recognizes only full lists of arXiv IDs and keeps keyword queries intact", () => {
    expect(arxivIds("arXiv:2004.04906, https://arxiv.org/abs/2104.08663v4,2004.04906")).toEqual(["2004.04906", "2104.08663v4"]);
    expect(arxivIds("dense retrieval 2004.04906")).toBeNull();
    expect(arxivIds("https://example.org/abs/2004.04906")).toBeNull();
  });
});
