import Markdown from 'react-markdown';
import { EvidencePanel, CitationMarkdown } from './EvidencePanel';
import type { Sources } from '@/lib/evidence';
import remarkGfm from 'remark-gfm';
import {
  parseLLMOutput,
  type AnalyzeOutput,
  type CriticOutput,
  type DecideOutput,
  type EvaluateItem,
  type IdeaItem,
  type SummarizeOutput,
} from '@researchflow/agent-runtime/output-parser';
import {
  AnalyzeResult,
  CriticResult,
  DecideResult,
  EvaluateResult,
  IdeaGenResult,
  SummarizeResult,
} from './ResultRenderers';

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--rf-text-dim)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
      {children}
    </div>
  );
}

function MarkdownContent({ content, textOnly }: { content: string; textOnly?: boolean }) {
  return (
    <div className="rf-md">
      <Markdown remarkPlugins={[remarkGfm]} disallowedElements={textOnly ? ['img'] : undefined}>{content}</Markdown>
    </div>
  );
}

function RawOutput({ outputData }: { outputData: unknown }) {
  const display = typeof outputData === 'string' ? outputData : JSON.stringify(outputData, null, 2);
  return (
    <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--rf-font-mono)', fontSize: 11, color: 'var(--rf-success)' }}>
      {display}
    </pre>
  );
}

function getAskAnswer(outputData: unknown) {
  if (typeof outputData === 'string') {
    const trimmed = outputData.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const unwrapped = JSON.parse(trimmed);
        return typeof unwrapped === 'string' ? unwrapped : outputData;
      } catch {
        return outputData;
      }
    }
    return outputData;
  }

  if (outputData && typeof outputData === 'object') {
    const object = outputData as Record<string, unknown>;
    const candidate = object.answer ?? object.content ?? object.text ?? object.result;
    return typeof candidate === 'string' ? candidate : JSON.stringify(outputData, null, 2);
  }
  return String(outputData ?? '');
}

interface NodeOutputProps {
  moduleType: string;
  outputData: unknown;
  status: 'queued' | 'running' | 'done';
  sources: Sources;
  onFocusNode: (id: string) => void;
}

function CompletedOutput(props: NodeOutputProps) {
  const { moduleType, outputData } = props;
  const headings: Record<string, string> = {
    'library-search': '检索结果', 'arxiv-search': '检索结果', 'web-fetch': '网页内容',
    planner: '研究计划', 'library-save': '运行结果', refine: '运行结果',
  };
  if (headings[moduleType]) {
    return (
      <div>
        <SectionHeading>{headings[moduleType]}</SectionHeading>
        <MarkdownContent content={String(outputData ?? '')} textOnly />
      </div>
    );
  }
  if (moduleType === 'ask') return <div className="rf-md rf-answer">
    <CitationMarkdown>{getAskAnswer(outputData)}</CitationMarkdown>
  </div>;

  const raw = typeof outputData === 'string' ? outputData : JSON.stringify(outputData);
  const parsed = parseLLMOutput(raw);
  const renderers: Record<string, React.ReactNode> = parsed
    ? {
        analyze: <AnalyzeResult data={parsed as AnalyzeOutput} />,
        summarize: <SummarizeResult data={parsed as SummarizeOutput} />,
        'idea-gen': <IdeaGenResult data={parsed as IdeaItem[]} />,
        evaluate: <EvaluateResult data={parsed as EvaluateItem[]} />,
        decide: <DecideResult data={parsed as DecideOutput} />,
        critic: <CriticResult data={parsed as CriticOutput} />,
      }
    : {};

  return (
    <div>
      <SectionHeading>分析结果</SectionHeading>
      {renderers[moduleType] ?? <RawOutput outputData={outputData} />}
    </div>
  );
}

export function NodeOutput(props: NodeOutputProps) {
  const { outputData, status } = props;
  if (status === 'done') return <EvidencePanel sources={props.sources} onFocusNode={props.onFocusNode}>
    <CompletedOutput {...props} />
  </EvidencePanel>;

  return (
    <div style={{ marginBottom: 20 }}>
      <SectionHeading>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="rf-dot rf-dot--running" />
          {status === 'queued' ? '排队中' : '实时输出'}
        </span>
      </SectionHeading>
      {outputData != null ? (
        <div style={{ maxHeight: 320, overflow: 'auto', padding: '12px 14px', borderRadius: 8, backgroundColor: 'var(--rf-surface)', border: '1px solid var(--rf-border)' }}>
          {typeof outputData === 'string' ? <MarkdownContent content={outputData} textOnly /> : <RawOutput outputData={outputData} />}
        </div>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--rf-text-muted)' }}>等待模型响应…</div>
      )}
    </div>
  );
}
