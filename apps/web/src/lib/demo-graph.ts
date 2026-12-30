import { researchMaterials, traceEvidence, type NodeRecord } from '@researchflow/shared';

// Fixed excerpts from the versioned abstracts in docs/phase-2.md. The demo
// uses the same citation bindings as an answer produced by the local app.
export function demoGraph(workflowId: string) {
  const common = { workflowId, inputData: '', status: 'done', errorMessage: null };
  const papers = [
    {
      name: 'DPR', version: '2004.04906v3',
      title: 'Dense Passage Retrieval for Open-Domain Question Answering',
      quote: 'our dense retriever outperforms a strong Lucene-BM25 system largely by 9%-19% absolute in terms of top-20 passage retrieval accuracy',
      context: 'When evaluated on a wide range of open-domain QA datasets, ',
    },
    {
      name: 'BEIR', version: '2104.08663v4',
      title: 'BEIR: A Heterogenous Benchmark for Zero-shot Evaluation of Information Retrieval Models',
      quote: '18 publicly available datasets from diverse text retrieval tasks and domains and evaluate 10 state-of-the-art retrieval systems',
      context: 'We leverage a careful selection of ',
    },
  ];
  const sources = papers.map(({ name, title, version, quote, context }, i) => ({
    ...common, id: 'shape:' + crypto.randomUUID(), type: 'arxiv-search', positionX: 0, positionY: 228 * i,
    config: JSON.stringify({ _label: name + ' · 摘要节选', query: version }),
    outputData: '# arXiv 检索：' + version + '\n\n共 1 篇\n\n## 1. ' + title +
      '\n**链接**: https://arxiv.org/abs/' + version + '\n\n' + context + quote + '…',
  }));
  const question = '稠密检索在所有场景下都优于 BM25 吗？';
  const outputData = '仅凭这两段摘要无法得出这个结论。\n\n在开放域问答数据集上，DPR 的 top-20 段落检索准确率比 Lucene-BM25 高 9–19 个百分点 [1]。' +
    'BEIR 涵盖 18 个数据集和 10 个系统 [2]，但这段节选没有逐个数据集的对比结果。';
  const { items, omitted } = researchMaterials(sources.map(n => ({ nodeId: n.id, nodeType: n.type, data: n.outputData })), question);
  const evidence = traceEvidence(items, omitted, outputData, papers.map((p, i) => ({ id: i + 1, quote: p.quote })));
  const answer = {
    ...common, id: 'shape:' + crypto.randomUUID(), type: 'ask', positionX: 342, positionY: 84, outputData,
    config: JSON.stringify({ _label: '示例回答 · DPR 与 BM25', question, _sourceIds: sources.map(n => n.id), _evidence: evidence }),
  };
  const connections = sources.map(s => ({
    id: crypto.randomUUID(), sourceNodeId: s.id, targetNodeId: answer.id, sourcePort: 'out', targetPort: 'in',
  }));
  return { nodes: [...sources, answer] satisfies NodeRecord[], connections, answerId: answer.id };
}
