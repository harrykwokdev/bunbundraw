import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, CircleAlert, ExternalLink, FileSearch, LocateFixed,
  Paperclip, ScanSearch, ShieldCheck, X } from 'lucide-react';
import { useEditor, type TLShapeId } from 'tldraw';
import { diagnosisSnapshot, isOriginalSource, modelConnection, paperIdSchema,
  type Confirmation, type Diagnosis, type DiagnosisRequest, type ResearchRound } from '@researchflow/shared';
import { nodeTitle } from '@/lib/canvas-agent';
import type { WorkflowNode } from '@/store/workflow-store';
import { useWorkflowStore } from '@/store/workflow-store';
import { AgentMaterialPicker, AgentModelPicker, useAgentModel } from './AgentComposer';
import { DiagnosisOverlay } from './DiagnosisOverlay';
import { ModuleIcon } from './ModuleIcon';

const labels: Record<Diagnosis['kind'], string> = {
  sufficient: '现有依据已足够', insufficient: '证据不足', review: '需要人工复核',
  search: '建议补查一篇论文', reuse: '可直接复用已有材料',
};
interface Props {
  resume?: ResearchRound;
  workflowId: string;
  answer: WorkflowNode;
  nodes: WorkflowNode[];
  inputs: WorkflowNode[];
  settingsOpen: boolean;
  onSettings: () => void;
  onApprove: (approval: Confirmation) => void;
  onClose: () => void;
}

export function ContinueResearch({ workflowId, answer, nodes, inputs, settingsOpen, onSettings, onClose, onApprove, resume }: Props) {
  const editor = useEditor();
  const revision = useWorkflowStore(s => s.revision);
  const saving = useWorkflowStore(s => s.saveStatus);
  const [question, setQuestion] = useState(resume?.question ?? String(answer.config.question || ''));
  const [ids, setIds] = useState(() => resume?.sourceIds ?? inputs.filter(isOriginalSource).map(n => n.id));
  const [paper, setPaper] = useState(resume?.allowedPaper ?? '');
  const [picking, setPicking] = useState(!ids.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Diagnosis>();
  const [focus, setFocus] = useState(0);
  const [showCanvas, setShowCanvas] = useState(false);
  const inherited = resume?.modelConfigId ?? answer.config._llmConfigId;
  const model = useAgentModel(inherited, inherited === answer.config._llmConfigId ? answer.config._modelVersion : undefined);
  const restoring = useRef(resume);
  const active = useRef<AbortController | null>(null);
  const proposalId = useRef<string | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const choices = nodes.filter(isOriginalSource);
  const sources = ids.flatMap(id => choices.filter(n => n.id === id));
  const validPaper = !paper.trim() || paperIdSchema.safeParse(paper).success;
  const complete = sources.length > 0 && sources.length === ids.length && ids.length <= 24;
  const synced = saving !== 'saving' && saving !== 'error';
  const ready = synced && model.selected && question.trim() && question.length <= 3000 && validPaper && complete;
  const snapshot = diagnosisSnapshot([answer, ...sources]);
  const pending = result?.kind === 'search' || result?.kind === 'reuse';
  const modelKey = JSON.stringify([model.selected?.id, model.selected?.provider, model.selected?.model, model.selected?.baseUrl]);
  const discard = useCallback(() => {
    const id = proposalId.current;
    if (!id) return;
    proposalId.current = null;
    void fetch('/api/diagnosis/decline', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflowId, proposalId: id }),
    }).catch(() => { /* The local preview has already been removed. */ });
  }, [workflowId]);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
  }
  useEffect(() => {
    const saved = restoring.current;
    restoring.current = undefined;
    if (saved?.diagnosis?.proposal) {
      proposalId.current = saved.id;
      if (saved.snapshot === snapshot && saved.revision === revision && saved.modelConfigId === model.selected?.id &&
          saved.model === model.selected?.model && saved.provider === model.selected?.provider) {
        setResult(saved.diagnosis);
      } else {
        discard();
        setError('当前材料或模型与上次预览不一致，请重新诊断。');
      }
    } else {
      setResult(undefined);
      setError('');
    }
    setBusy(false);
    return () => {
      active.current?.abort();
      active.current = null;
      discard();
    };
  }, [snapshot, modelKey, revision, discard]);
  useEffect(() => {
    if (settingsOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      if (busy) cancel();
      else if (picking) setPicking(false);
      else onClose();
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [settingsOpen, busy, picking, onClose]);

  function request(): DiagnosisRequest {
    return {
      workflowId, revision, nodeId: answer.id, question: question.trim(), sourceIds: ids, snapshot,
      modelConfigId: model.selected.id,
      allowedPaper: paper.trim() || undefined, llmSettings: modelConnection(model.selected),
    };
  }
  function approve() {
    const proposal = result?.proposal;
    if (!ready || !proposal || proposal.revision !== revision || proposal.id !== proposalId.current) return;
    proposalId.current = null;
    onApprove({ ...request(), proposal, runId: crypto.randomUUID() });
  }
  async function diagnose() {
    if (!ready || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPicking(false);
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/diagnosis', {
        method: 'POST', body: JSON.stringify(request()), headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(response.status === 400 ? '请检查研究问题、模型和选中的材料。' : data.error || '诊断失败，请稍后重试。');
        return;
      }
      proposalId.current = data.proposal?.id ?? null;
      setResult(data);
      scroll.current?.scrollTo(0, 0);
    } catch {
      if (!controller.signal.aborted) setError('连接中断，没有自动重试。请检查本地服务。');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  function locate(node: WorkflowNode) {
    setShowCanvas(true);
    const box = editor.getShapePageBounds(node.id as TLShapeId);
    if (box) editor.zoomToBounds(box, { targetZoom: 1, animation: { duration: 180 } });
  }
  function toggle(id: string) {
    setIds(current => current.includes(id) ? current.filter(i => i !== id) : [...current, id]);
  }

  return <>
    <DiagnosisOverlay key={focus} nodes={nodes} answer={answer} sources={sources} result={result} />
    {createPortal(<aside className="rf-detail rf-diagnosis" data-map={showCanvas} role="dialog" aria-label="继续研究">
      <header className="rf-row">
        <button className="rf-icon-btn" aria-label="返回原回答" onClick={onClose}><ArrowLeft size={17} /></button>
        <h2>继续研究</h2><span className="rf-readonly"><ShieldCheck size={14} />{pending ? '待确认' : '只读诊断'}</span>
        <button className="rf-secondary rf-toggle-map" onClick={() => {
          if (!showCanvas) setFocus(f => f + 1);
          setShowCanvas(!showCanvas);
        }}>{showCanvas ? '返回诊断' : '查看画布'}</button>
        <button className="rf-icon-btn" aria-label="关闭诊断" onClick={onClose}><X size={17} /></button>
      </header>
      <div ref={scroll} className="rf-diag-content">
        <button className="rf-original" onClick={() => locate(answer)} title="在画布上定位原回答">
          <ModuleIcon type="ask" /><span>原回答</span><b>{nodeTitle(answer)}</b><LocateFixed size={15} />
        </button>
        {result ? <>
          {question.length > 100
            ? <details className="rf-diag-question"><summary>本次问题 · {question.slice(0, 24)}…</summary><p>{question}</p></details>
            : <p className="rf-diag-question">{question}</p>}
          <div className="rf-verdict" data-kind={result.kind} role="status">
            <h3>{pending ? <FileSearch /> : result.kind === 'sufficient' ? <CheckCircle2 /> : <CircleAlert />}{labels[result.kind]}</h3>
            <p>{result.summary}</p>
            {result.gap && <p><b>{pending ? '要补充的内容' : '适用限制'}</b>{result.gap}</p>}
          </div>
          <div className="rf-row rf-diag-label"><strong>{pending ? '分支预览' : '本次核对'}</strong>
            <button className="rf-quiet" onClick={() => { setFocus(f => f + 1); setShowCanvas(true); }}><LocateFixed size={14} />查看全貌</button>
          </div>
          <div className="rf-diag-plan">
            {sources.map(n => <button key={n.id} onClick={() => locate(n)}>
              <ModuleIcon type={n.type} /><span>{nodeTitle(n)}</span><small>{pending ? '复用' : '已选'}</small>
            </button>)}
            {result.paper && <div><ModuleIcon type="arxiv-search" /><span>arXiv · {result.paper}</span><small>拟检索</small></div>}
            {pending && <div><ModuleIcon type="ask" /><span>保留原回答，另写一份回答</span><small>拟新增</small></div>}
          </div>
          {result.proposal ? <div className="rf-budget">
            <strong>确认后最多调用模型 {result.proposal.budget.answers + result.proposal.budget.reviews} 次 · 检索 {result.proposal.budget.searches} 次</strong>
            <p>{model.selected?.model} · 作答和复核各一次，不写入文献库。</p>
          </div> : <p className="rf-diag-note">诊断已结束，未新增节点或发起检索。</p>}
          {!!result.claims.length && <section className="rf-diag-evidence">
            <strong>主张与原文</strong>
            <p className="rf-diag-note">已核对引文字面匹配，含义与适用范围仍需判断。</p>
            {result.claims.map((claim, index) => <details key={index} open={index === 0}>
              <summary><span>{claim.statement}</span><ChevronDown size={15} /></summary>
              <p>{claim.scope}</p>
              <blockquote>{claim.quote}</blockquote>
              <button onClick={() => { const node = sources.find(s => s.id === claim.nodeId); if (node) locate(node); }}>
                <LocateFixed size={14} />{claim.label}
              </button>
              {claim.url?.startsWith('https://arxiv.org/abs/') && <a className="rf-diag-article"
                target="_blank" rel="noopener noreferrer" href={claim.url}>
                arXiv · {claim.url.split('/abs/')[1]} <ExternalLink size={12} />
              </a>}
            </details>)}
          </section>}
          {!!result.omitted && <p className="rf-caution">受输入长度限制，另有 {result.omitted} 项未纳入本次诊断。</p>}
        </> : busy ? <div role="status" className="rf-diagnosing">
          <ScanSearch size={29} /><h3>正在核对原文与回答</h3>
          <p>{model.selected?.model} · {sources.length} 份材料</p>
          <p>本次只做判断，不检索也不改动画布。</p>
        </div> : <>
          <label className="rf-diag-field">这次想核对什么？
            <textarea rows={4} className="rf-prompt-field" maxLength={3000} value={question}
              onChange={e => setQuestion(e.target.value)} placeholder="写下要核对的结论或需要补足的证据…" />
          </label>
          <div className="rf-row rf-diag-label"><strong>原始材料 · {sources.length}</strong>
            <button className="rf-quiet" aria-expanded={picking} onClick={() => setPicking(!picking)}>
              <Paperclip size={14} />{picking ? '收起' : '选择材料'}
            </button>
          </div>
          <div className="rf-chips">{ids.map(id => {
            const n = sources.find(s => s.id === id);
            return <button key={id} title={'移除 ' + (n ? nodeTitle(n) : '失效材料')} onClick={() => toggle(id)}>
              {n && <ModuleIcon type={n.type} size={14} />}<span>{n ? nodeTitle(n) : '失效材料'}</span><X size={13} />
            </button>;
          })}</div>
          {picking && !!choices.length && <AgentMaterialPicker nodes={choices} ids={ids} toggle={toggle}
            done={() => setPicking(false)} eligible={isOriginalSource} />}
          {!choices.length ? <p className="rf-caution">暂无已完成的原始材料，请先运行文本、PDF、网页或论文节点。</p>
            : !complete && <p className="rf-caution">请选择 1 至 24 份已就绪的原始材料。</p>}
          <p className="rf-diag-note">仅使用选中的原文。综述和其他回答不作为原始证据。</p>
          <label className="rf-diag-field">允许建议补查的 arXiv 编号（选填）
            <input className="rf-prompt-field" placeholder="例如 2104.08663v4" value={paper}
              onChange={e => setPaper(e.target.value)} aria-invalid={!validPaper} />
          </label>
          {!validPaper && <p className="rf-caution">请填写一个有效的论文编号，可包含版本号。</p>}
          <p className="rf-diag-note">留空时只核对现有材料。填写后也不会自动检索。</p>
          <div className="rf-row rf-diag-label"><strong>诊断模型</strong><AgentModelPicker model={model} onSettings={onSettings} /></div>
          <p className="rf-diag-note">将向该模型发送原回答、本次问题、所选材料的原文或节选，以及填写的编号。</p>
          {error && <p role="alert" className="rf-caution">{error}</p>}
        </>}
      </div>
      {!synced && <p role="status" className="rf-caution">{saving === 'saving' ? '正在保存画布…' : '画布未保存，请检查保存状态后重新诊断。'}</p>}
      <footer className="rf-row">
        {result ? <>
          <button className="rf-quiet" onClick={() => { discard(); setShowCanvas(false); setResult(undefined); scroll.current?.scrollTo(0, 0); }}>调整范围</button>
          <button className={pending ? 'rf-secondary' : 'rf-primary'} onClick={onClose}>到此为止</button>
          {result.proposal && <button className="rf-primary" disabled={!ready} onClick={approve}>确认并继续 <ArrowRight size={15} /></button>}
        </> : busy ? <button className="rf-secondary" onClick={cancel}>取消诊断</button> : <>
          <span>调用模型 1 次 · 不写入画布</span>
          <button className="rf-primary" disabled={!ready} onClick={diagnose}>开始诊断 <ArrowRight size={15} /></button>
        </>}
      </footer>
    </aside>, document.body)}
  </>;
}
