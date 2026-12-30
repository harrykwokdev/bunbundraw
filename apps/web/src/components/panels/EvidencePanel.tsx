import { Children, createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ArrowUpRight, ChevronDown, ExternalLink, FileSearch } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { normalizeQuote, reviewLabels } from '@researchflow/shared';
import type { Sources } from '@/lib/evidence';

type Source = Sources['items'][number];
const CitationContext = createContext<{
  sources: Sources;
  jump: (index: number, from: HTMLElement) => void;
} | null>(null);

export function CitedText({ children }: { children: ReactNode }) {
  const ctx = useContext(CitationContext);
  if (!ctx?.sources.items.length) return children;
  return Children.map(children, (child) => {
    if (typeof child !== 'string') return child;
    return child.split(/(\[\d{1,4}\])/g).map((part, i) => {
      if (!(i % 2)) return part;
      const index = Number(part.slice(1, -1)) - 1;
      const item = ctx.sources.items[index];
      if (!item) return <span className="rf-bad-ref" key={i} title="没有对应的材料">{part}</span>;
      return <button className="rf-citation" data-warning={item.rejected || undefined} key={i}
        title={item.kind + ' · ' + item.title} aria-label={'核对材料 ' + (index + 1)}
        onClick={(e) => ctx.jump(index, e.currentTarget)}>{part}</button>;
    });
  });
}

export function CitationMarkdown({ children }: { children: string }) {
  return <Markdown remarkPlugins={[remarkGfm]} disallowedElements={['img']} components={{
    p: ({ children }) => <p><CitedText>{children}</CitedText></p>,
    li: ({ children }) => <li><CitedText>{children}</CitedText></li>,
    td: ({ children }) => <td><CitedText>{children}</CitedText></td>,
    strong: ({ children }) => <strong><CitedText>{children}</CitedText></strong>,
    em: ({ children }) => <em><CitedText>{children}</CitedText></em>,
  }}>{children}</Markdown>;
}

function MatchedPassages({ item, selected }: { item: Source; selected?: string }) {
  const text = item.content;
  const spans = item.quotes.filter(q => !selected || q === selected).flatMap(quote => {
    const pattern = normalizeQuote(quote).split(' ').map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const match = new RegExp(pattern, 'u').exec(text);
    return match ? [{ start: match.index, quote: match[0] }] : [];
  }).sort((a, b) => a.start - b.start);
  const fragments: ReactNode[] = [];
  let cursor = 0;
  for (const { start, quote } of spans) {
    if (start < cursor) continue;
    fragments.push(text.slice(cursor, start), <mark key={start}>{quote}</mark>);
    cursor = start + quote.length;
  }
  return <div className="rf-passage" tabIndex={0} ref={(el) => {
    const mark = el?.querySelector('mark');
    if (el && mark) el.scrollTop = Math.max(0, mark.offsetTop - 55);
  }}>{fragments}{text.slice(cursor)}</div>;
}

function sourceLabel(item: Source) {
  if (item.rejected) return '引文未匹配';
  if (!item.used) return '未引用';
  if (item.kind === '上游模型输出') return '二手材料';
  if (item.quotes.length) return item.quotes.length + ' 处匹配';
  return '仅有编号';
}

export function EvidencePanel({ sources, onFocusNode, children }: {
  sources: Sources; onFocusNode: (id: string) => void; children: ReactNode;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [selected, setSelected] = useState<string>();
  const reader = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement | null>(null);
  const { items, missing, omitted, changed, review, difference } = sources;
  const cited = items.filter((item) => item.used);
  const primary = cited.filter((item) => item.kind !== '上游模型输出' && item.kind !== '检索无结果');
  const matched = primary.filter((item) => item.quotes.length && !item.rejected);
  function jump(index: number, origin: HTMLElement, quote?: string) {
    from.current = origin;
    setSelected(quote);
    setActive(index);
    requestAnimationFrame(() =>
      reader.current?.querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: 'start' }));
  }
  return <>
    {changed && <div className="rf-caution">输入已变化，无法复现当时的材料。请重新运行后再核对引用。</div>}
    {!!items.length && <div className="rf-proof-summary">
      <FileSearch size={15} /><span>{cited.length ? '引用 ' + cited.length + ' 项 · ' + matched.length + ' 项匹配原文' : '未标注有效引用'}</span>
      <button onClick={() => reader.current?.scrollIntoView({ block: 'start' })}>核对证据 ↓</button>
    </div>}
    {!!missing.length && <div role="alert" className="rf-caution">没有对应材料的编号 {missing.map((id) => '[' + id + ']').join(' ')}</div>}
    {!!cited.length && !primary.length && <div className="rf-caution">只引用了上游结果，请沿原节点核对一手材料。</div>}
    {!!cited.some((item) => item.rejected) && <div className="rf-caution">部分引文在对应材料中找不到，请展开核对。</div>}
    <CitationContext.Provider value={{ sources, jump }}>{children}</CitationContext.Provider>
    {review && <section className="rf-assessment" data-verdict={review.verdict} aria-label="本轮复核">
      <header><b>{reviewLabels[review.verdict]}</b><span>模型复核 · {review.checks.length} 项主张</span></header>
      <p>{review.summary}</p>
      {!!review.added.length && <div className="rf-new-sources">新增材料{review.added.map(id => items[id-1] &&
        <button key={id} onClick={e => jump(id-1, e.currentTarget)}>[{id}] {items[id-1].title}</button>)}</div>}
      {!!review.unresolved.length && <section><strong>仍待解决</strong>
        {review.unresolved.map((issue, i) => <p key={i}>{issue}</p>)}</section>}
      {!!review.checks.length && <details open={review.verdict !== 'supported'}>
        <summary>逐项核对 · {review.checks.length} 项</summary>
        {review.checks.map((check, i) => <div key={i} data-check={check.assessment}>
          <button onClick={e => jump(check.source - 1, e.currentTarget, check.quote)}>
            [{check.source}] {check.statement} ↗
          </button>
          <p><b>{check.assessment === 'supported' ? '有依据' : check.assessment === 'mismatch' ? '不符' : '未核清'}</b> {check.reason}</p>
        </div>)}
      </details>}
      {difference && <details><summary>与原回答对照</summary>
        {difference.before && <p><b>原有表述</b>{difference.before}</p>}
        {difference.after && <p><b>本轮改写或新增</b>{difference.after}</p>}
        {!difference.before && !difference.after && <p>正文没有变化。</p>}
      </details>}
    </section>}
    {!!items.length && <div ref={reader} className="rf-reader" role="region" aria-label="研究证据">
      <strong>研究证据 · {items.length} 项输入</strong>
      <p className="rf-caption">高亮表示引文与材料字面匹配，结论是否成立仍需核对上下文。</p>
      {!!omitted && <p className="rf-caption">本次另有 {omitted} 项内容未送入模型。</p>}
      {items.map((item, i) => <div key={i} className="rf-proof-item">
        <button className="rf-proof-toggle" aria-expanded={active === i}
          onClick={() => { setSelected(undefined); setActive(active === i ? null : i); }}>
          <b>[{i + 1}]</b>
          <span><strong>{item.title}</strong><small>{item.kind}{item.page && ' · 第 ' + item.page + ' 页'}
            {item.excerpted && item.range ? ' · 节选 ' + (item.range.start+1) + '–' + item.range.end + ' / ' + item.range.total :
              (item.excerpted ? ' · 节选 ' : ' · ') + item.content.length.toLocaleString()} 字符</small></span>
          <small data-tone={item.rejected ? 'warning' : item.used && item.quotes.length && item.kind !== '上游模型输出' ? 'match' : undefined}>{sourceLabel(item)}</small>
          <ChevronDown size={14}/>
        </button>
        {active === i && <div className="rf-excerpt">
          <MatchedPassages item={item} selected={selected} />
          <div className="rf-row">
            {item.url && <a className="rf-quiet" href={item.url} target="_blank" rel="noreferrer">打开原文 <ExternalLink size={13}/></a>}
            <button className="rf-quiet" onClick={() => onFocusNode(item.source)}>定位原节点 <ArrowUpRight size={13}/></button>
            {from.current && <button className="rf-quiet" onClick={() => {
              from.current?.focus({ preventScroll: true });
              from.current?.scrollIntoView({ block: 'center' });
            }}><ArrowUp size={13}/>返回引用</button>}
          </div>
        </div>}
      </div>)}
    </div>}
  </>;
}
