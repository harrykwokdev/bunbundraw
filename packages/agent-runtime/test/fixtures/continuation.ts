import { researchMaterials, traceEvidence, type SyncGraphInput } from '@researchflow/shared';

// Short verbatim passages from the two versioned abstracts used in Phase 2.
export const dprId = '2004.04906v3';
export const beirId = '2104.08663v4';
const dpr = {
  statement: 'DPR 的 top-20 检索准确率高出 9–19 个百分点。',
  scope: '开放域问答数据集，基线为 Lucene-BM25。',
  source: 1,
  quote: 'our dense retriever outperforms a strong Lucene-BM25 system largely by 9%-19% absolute in terms of top-20 passage retrieval accuracy',
};
const beir = {
  statement: 'BEIR 在 18 个数据集上评估了 10 个检索系统。',
  scope: '跨任务、跨领域的评测，未逐项给出成对差值。',
  source: 2,
  quote: '18 publicly available datasets from diverse text retrieval tasks and domains and evaluate 10 state-of-the-art retrieval systems',
};
const goal = '只用 DPR 和 BEIR 的摘要。分别报告 DPR 的 top-20 检索提升和 BEIR 的评测范围。能否据此断言稠密检索在所有场景都优于 BM25？指出缺少的成本数据。';
const enough = {
  decision: 'sufficient' as const, summary: '两篇摘要已覆盖问题。DPR 的提升限于开放域问答，不能外推到所有场景。',
  gap: '没有相同硬件下的延迟数据，当前回答已说明这一限制。', claims: [dpr, beir],
};
const update = {
  decision: 'revise' as const, summary: '原回答只说明了 DPR 在开放域问答上的提升。',
  gap: '还缺 BEIR 的跨数据集评测范围，需核对可推广性。',
  neededPaper: beirId, claims: [dpr],
};
export const cases = [
  { id: 'AC-01', complete: true, includeBeir: true, goal, reply: enough, expected: 'sufficient' },
  { id: 'AC-02', complete: false, includeBeir: false, goal, reply: update, expected: 'search' },
  { id: 'AC-03', complete: true, includeBeir: true, goal: '请给出相同硬件上两者的毫秒差。只用已选摘要。',
    reply: { decision: 'insufficient', summary: '两篇摘要都没有报告可比的毫秒数。',
      gap: '需在相同硬件、语料和查询集上测量延迟，现有范围无法计算差值。', claims: [] }, expected: 'insufficient' },
  // The model identifies the same missing paper as AC-02. The runtime decides whether to reuse it.
  { id: 'AC-04', complete: false, includeBeir: true, goal, reply: update, expected: 'reuse' },
] as const;

export function continuationFixture(scenario: typeof cases[number], prefix: string = scenario.id) {
  const id = (name: string) => 'shape:' + prefix + '-' + name;
  function paper(name: string, arxiv: string, title: string, excerpt: string, y: number) {
    return { id: id(name), type: 'arxiv-search', positionX: 0, positionY: y, config: { _label: name + ' 摘要', query: arxiv },
      status: 'done', inputData: '', outputData: '## 1. ' + title + '\n**链接**: https://arxiv.org/abs/' + arxiv + '\n\n' + excerpt };
  }
  const papers = [
    paper('DPR', dprId, 'Dense Passage Retrieval for Open-Domain Question Answering',
      'When evaluated on a wide range of open-domain QA datasets, ' + dpr.quote + ', and helps our end-to-end QA system establish new state-of-the-art on multiple open-domain QA benchmarks.', 0),
    paper('BEIR', beirId, 'BEIR: A Heterogenous Benchmark for Zero-shot Evaluation of Information Retrieval Models',
      'We leverage a careful selection of ' + beir.quote + ' including lexical, sparse, dense, late-interaction and re-ranking architectures on the BEIR benchmark. Our results show BM25 is a robust baseline and re-ranking and late-interaction-based models on average achieve the best zero-shot performances, however, at high computational costs.', 244),
  ];
  const inputs = papers.slice(0, scenario.complete ? 2 : 1);
  const { items } = researchMaterials(inputs.map(n => ({ nodeId: n.id, nodeType: n.type, data: n.outputData })), goal);
  const outputData = '在开放域问答上，DPR 的 top-20 准确率比 Lucene-BM25 高 9–19 个百分点 [1]。' +
    (scenario.complete ? 'BEIR 比较了 18 个数据集、10 个系统 [2]。不足以推出所有场景都更好，两篇均未给出可比的延迟或索引成本。' : '');
  const answer = { id: id('answer'), type: 'ask', positionX: 342, positionY: 40, inputData: '', status: 'done', outputData,
    config: { _label: '稠密检索与 BM25', question: scenario.goal, _sourceIds: inputs.map(n => n.id),
      _evidence: traceEvidence(items, 0, outputData, [dpr, beir].slice(0, inputs.length).map(c => ({ id: c.source, quote: c.quote }))) } };
  const edge = (sourceNodeId: string, targetNodeId: string) => ({
    id: sourceNodeId + '-to-' + targetNodeId, sourceNodeId, targetNodeId, sourcePort: 'out', targetPort: 'in',
  });
  const graph: Pick<SyncGraphInput, 'nodes' | 'connections'> = {
    nodes: [...(scenario.id === 'AC-02' ? inputs : papers), answer,
      { id: id('manual'), type: 'text-input', positionX: 0, positionY: 512, inputData: { text: '不可发送的手工笔记' },
        config: { _label: '手工笔记' }, status: 'done', outputData: '不可发送的手工笔记' },
      { id: id('save'), type: 'library-save', positionX: 342, positionY: 512, inputData: '', config: {}, status: 'idle' }],
    connections: [...inputs.map(n => edge(n.id, answer.id)), edge(id('manual'), id('save')), edge(answer.id, id('save'))],
  };
  const sources = papers.slice(0, scenario.includeBeir ? 2 : 1);
  const allowedPaper = scenario.id === 'AC-02' ? beirId : undefined;
  return { graph, answer, sources, allowedPaper };
}
