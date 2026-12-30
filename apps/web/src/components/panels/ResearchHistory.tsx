import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { contentStamp, hasResult, reviewLabels, stageNames, type ResearchRound } from '@researchflow/shared';
import { useWorkflowStore, type WorkflowNode } from '@/store/workflow-store';
import { loadWorkflow } from '@/lib/workflows';

const outcomes = { ...reviewLabels, sufficient: '依据足够', declined: '已结束', expired: '提案失效',
  failed: '未完成', cancelled: '已取消', interrupted: '已中断' };
const status = { running: '进行中', done: '已完成', failed: '未完成', cancelled: '已取消', interrupted: '中断' };

function describe(round: ResearchRound) {
  if (round.outcome) return outcomes[round.outcome];
  if (round.state === 'waiting') return '待确认';
  return stageNames[round.steps.at(-1)!.stage] + '中';
}

export function ResearchHistory({ node, changed, onResume, onFocus }: {
  node: WorkflowNode; changed?: boolean; onResume: (round: ResearchRound) => void; onFocus: (id: string) => void;
}) {
  const workflowId = useWorkflowStore(s => s.workflowId);
  const revision = useWorkflowStore(s => s.revision);
  const [rounds, setRounds] = useState<ResearchRound[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!workflowId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch('/api/diagnosis/rounds/' + encodeURIComponent(workflowId!) + '/' +
          encodeURIComponent(node.id), { signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const records: ResearchRound[] = await response.json();
        if (signal.aborted) return;
        // A tab opened between append and finalization has an intermediate revision.
        // Only refresh that exact snapshot, and never replace local edits.
        const finishing = records.find(r => r.approvedAt && r.state === 'closed' && r.revision + 1 === revision);
        if (finishing) {
          const latest = await loadWorkflow(finishing.workflowId);
          const store = useWorkflowStore.getState();
          if (!signal.aborted && store.workflowId === workflowId && store.revision === revision &&
              latest.revision > revision && store.saveStatus === 'idle' && !store.run && !store.pendingSnapshot) {
            store.activateWorkflow(latest);
            return;
          }
        }
        setRounds(records);
        setFailed(false);
        // During a reconnect read only the journal. Never resubmit a diagnosis or approval.
        if (records.some(r => r.state === 'running' || r.state === 'diagnosing')) timer = setTimeout(load, 2000);
      } catch { if (!signal.aborted) setFailed(true); }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [workflowId, node.id, revision]);
  if (failed) return <p className="rf-caution">未能读取研究记录。请刷新查看最后的进度。</p>;
  if (!rounds.length) return null;
  const first = rounds[0];
  const waiting = rounds.find(r => r.state === 'waiting' && r.revision === revision && hasResult(node));
  const historic = first.answerId === node.id && (changed || node.status === 'stale' ||
    first.answerStamp && first.answerStamp !== contentStamp(String(node.outputData)));
  return <section className="rf-rounds">
    {waiting && <button className="rf-resume" onClick={() => onResume(waiting)}>恢复待确认提案</button>}
    <details>
      <summary><Clock3 size={14}/>研究记录 · {rounds.length} 轮<span>{historic ? '历史版本' : describe(first)} · 模型 {first.calls.models} · 检索 {first.calls.searches}</span></summary>
      {rounds.map(r => <article key={r.id}>
        <b>{describe(r)} · {new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}</b>
        <p>{r.question}</p>
        <p>{r.model} · 模型 {r.calls.models} 次 · 检索 {r.calls.searches} 次</p>
        {r.diagnosis?.proposal && <p>{r.approvedAt ? '已确认' : '未确认'} · 复用 {r.sourceIds.length} 份材料 ·
          {r.diagnosis.proposal.search ? ' 补查 ' + r.diagnosis.proposal.search.paper : ' 不检索'} · 作答和复核各限一次</p>}
        <ol>{r.steps.map(step => <li key={step.stage}>{stageNames[step.stage]} · {status[step.status]}</li>)}</ol>
        {r.reason && <p>{r.reason}</p>}
        <details><summary>本轮材料 · {(r.answerMaterials ?? r.materials).length} 项</summary>
          {(r.answerMaterials ?? r.materials).map((m, i) => <button key={i} onClick={() => onFocus(m.source)}>
            [{i+1}] {m.label}{m.version && ' · ' + m.version}
            {m.range && m.excerpted && ' · ' + (m.range.start+1) + '–' + m.range.end + ' / ' + m.range.total} ↗
          </button>)}
        </details>
        {r.state === 'waiting' && r !== waiting && hasResult(node) && r.revision === revision &&
          <button onClick={() => onResume(r)}>恢复这份提案</button>}
      </article>)}
    </details>
    {first.outcome === 'interrupted' && <p className="rf-caution">{stageNames[first.steps.at(-1)!.stage]}时中断。{first.reason}</p>}
  </section>;
}
