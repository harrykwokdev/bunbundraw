import { CitedText, CitationMarkdown } from './EvidencePanel';
import type {
  AnalyzeOutput,
  SummarizeOutput,
  IdeaItem,
  EvaluateItem,
  DecideOutput,
  CriticOutput,
} from '@researchflow/agent-runtime/output-parser';

const sectionLabel: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: 'var(--rf-text-dim)',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  marginBottom: 6,
  marginTop: 14,
};

const tagList: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
};

const tag: React.CSSProperties = {
  fontSize: 11,
  padding: '3px 8px',
  borderRadius: 4,
  backgroundColor: 'var(--rf-surface-2)',
  color: 'var(--rf-text-muted)',
  lineHeight: 1.4,
};

/**
 * Render a markdown-formatted field. LLMs often respond with markdown even
 * inside structured JSON fields (bold/italic/lists/headings), so we treat
 * all long-form fields as markdown and use the global .rf-md stylesheet.
 */
function MD({ children }: { children: string | undefined | null }) {
  if (!children) return null;
  return (
    <div className="rf-md" style={{ fontSize: 12 }}>
      <CitationMarkdown>{children}</CitationMarkdown>
    </div>
  );
}

/** Compact card wrapper for highlighted long-form output */
function MDCard({ children }: { children: string | undefined | null }) {
  if (!children) return null;
  return (
    <div
      className="rf-md"
      style={{
        fontSize: 12,
        padding: '10px 12px',
        backgroundColor: 'var(--rf-surface)',
        borderRadius: 6,
        border: '1px solid var(--rf-border)',
      }}
    >
      <CitationMarkdown>{children}</CitationMarkdown>
    </div>
  );
}

const scoreBar = (value: number, max = 10) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
    <div
      style={{
        flex: 1,
        height: 6,
        borderRadius: 3,
        backgroundColor: 'var(--rf-surface-2)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          height: '100%',
          borderRadius: 3,
          width: `${(value / max) * 100}%`,
          backgroundColor:
            value >= 7 ? 'var(--rf-success)' : value >= 4 ? 'var(--rf-warning)' : 'var(--rf-error)',
          transition: 'width 0.3s var(--rf-ease)',
        }}
      />
    </div>
    <span style={{ fontSize: 11, color: 'var(--rf-text-muted)', fontWeight: 600, minWidth: 28, textAlign: 'right' }}>
      {value}/{max}
    </span>
  </div>
);

export function AnalyzeResult({ data }: { data: AnalyzeOutput }) {
  return (
    <div>
      <div style={{ ...sectionLabel, marginTop: 0 }}>核心问题</div>
      <MD>{data.coreProblem}</MD>

      <div style={sectionLabel}>方法论</div>
      <MD>{data.methodology}</MD>

      <div style={sectionLabel}>学术贡献</div>
      <div style={tagList}>
        {data.contributions?.map((c, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-success-bg)', color: 'var(--rf-success)' }}>
            <CitedText>{c}</CitedText>
          </span>
        ))}
      </div>

      <div style={sectionLabel}>局限性</div>
      <div style={tagList}>
        {data.limitations?.map((l, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-error-bg)', color: 'var(--rf-error)' }}>
            <CitedText>{l}</CitedText>
          </span>
        ))}
      </div>

      <div style={sectionLabel}>综合摘要</div>
      <MDCard>{data.summary}</MDCard>
    </div>
  );
}

export function SummarizeResult({ data }: { data: SummarizeOutput }) {
  return (
    <div>
      <div style={{ ...sectionLabel, marginTop: 0 }}>综述概要</div>
      <MDCard>{data.synthesis}</MDCard>

      <div style={sectionLabel}>共同主题</div>
      <div style={tagList}>
        {data.themes?.map((t, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-info-bg)', color: 'var(--rf-info)' }}>
            <CitedText>{t}</CitedText>
          </span>
        ))}
      </div>

      <div style={sectionLabel}>研究空白</div>
      <div style={tagList}>
        {data.gaps?.map((g, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-warning-bg)', color: 'var(--rf-warning)' }}>
            <CitedText>{g}</CitedText>
          </span>
        ))}
      </div>

      {data.comparisons?.length > 0 && (
        <>
          <div style={sectionLabel}>异同对比</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {data.comparisons.map((c, i) => (
              <div key={i} style={{ padding: '8px 12px', backgroundColor: 'var(--rf-surface)', borderRadius: 6, border: '1px solid var(--rf-border)' }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--rf-text)', marginBottom: 3 }}>{c.aspect}</div>
                <MD>{c.findings}</MD>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function IdeaGenResult({ data }: { data: IdeaItem[] }) {
  if (!Array.isArray(data)) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {data.map((idea, i) => (
        <div
          key={i}
          style={{
            padding: '12px 14px',
            borderRadius: 8,
            border: '1px solid var(--rf-border)',
            backgroundColor: 'var(--rf-surface)',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--rf-text)', marginBottom: 6 }}>
            {i + 1}. {idea.title}
          </div>
          <MD>{idea.description}</MD>
          <div style={{ display: 'flex', gap: 12, fontSize: 11, marginTop: 8, color: 'var(--rf-text-muted)' }}>
            <span>新颖性 · <strong style={{ color: 'var(--rf-text)' }}>{idea.novelty}</strong></span>
            <span>可行性 · <strong style={{ color: 'var(--rf-text)' }}>{idea.feasibility}</strong></span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function EvaluateResult({ data }: { data: EvaluateItem[] }) {
  if (!Array.isArray(data)) return null;

  const sorted = [...data].sort((a, b) => b.totalScore - a.totalScore);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {sorted.map((item, i) => {
        const s = item.scores;
        const isTop = i === 0;
        return (
          <div
            key={i}
            style={{
              padding: '12px 14px',
              borderRadius: 8,
              border: isTop ? '1px solid var(--rf-success)' : '1px solid var(--rf-border)',
              backgroundColor: isTop ? 'var(--rf-success-bg)' : 'var(--rf-surface)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--rf-text)' }}>{item.ideaTitle}</span>
              <span
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  color:
                    item.totalScore >= 7 ? 'var(--rf-success)'
                    : item.totalScore >= 4 ? 'var(--rf-warning)'
                    : 'var(--rf-error)',
                }}
              >
                {item.totalScore.toFixed(1)}
              </span>
            </div>

            {scoreBar(s.novelty)}
            {scoreBar(s.feasibility)}
            {scoreBar(s.dataAvailability)}
            {scoreBar(s.workload)}
            {scoreBar(s.impact)}

            <div style={{ marginTop: 8 }}>
              <MD>{item.reasoning}</MD>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CriticResult({ data }: { data: CriticOutput }) {
  const overall = typeof data.overall === 'number' ? data.overall : 0;
  const passes = data.passes === true;
  const verdictColor = passes ? 'var(--rf-success)' : 'var(--rf-warning)';
  const verdictBg = passes ? 'var(--rf-success-bg)' : 'var(--rf-warning-bg)';

  return (
    <div>
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 8,
          backgroundColor: verdictBg,
          border: `1px solid ${verdictColor}`,
          marginBottom: 12,
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
        }}
      >
        <span
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: verdictColor,
            lineHeight: 1,
          }}
        >
          {overall.toFixed(1)}
        </span>
        <span style={{ fontSize: 11, color: 'var(--rf-text-muted)' }}>/ 10</span>
        <span
          style={{
            marginLeft: 'auto',
            fontSize: 11,
            padding: '3px 9px',
            borderRadius: 999,
            backgroundColor: passes ? 'var(--rf-success)' : 'var(--rf-warning)',
            color: '#fff',
            fontWeight: 600,
          }}
        >
          {passes ? '通过' : '未通过'}
        </span>
      </div>

      {data.verdict && (
        <>
          <div style={{ ...sectionLabel, marginTop: 0 }}>总评</div>
          <MD>{data.verdict}</MD>
        </>
      )}

      <div style={sectionLabel}>各维度评分</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {Object.entries(data.scores ?? {}).map(([dim, val]) => (
          <div key={dim}>
            <div style={{ fontSize: 11, color: 'var(--rf-text-muted)', marginBottom: 2 }}>{dim}</div>
            {scoreBar(typeof val === 'number' ? val : 0)}
          </div>
        ))}
      </div>

      {data.issues && data.issues.length > 0 && (
        <>
          <div style={sectionLabel}>存在的问题</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {data.issues.map((s, i) => (
              <div
                key={i}
                style={{
                  fontSize: 12,
                  padding: '8px 10px',
                  borderRadius: 6,
                  backgroundColor: 'var(--rf-error-bg)',
                  border: '1px solid rgba(239, 68, 68, 0.2)',
                  color: 'var(--rf-text)',
                  lineHeight: 1.5,
                }}
              >
                <MD>{s}</MD>
              </div>
            ))}
          </div>
        </>
      )}

      {data.suggestions && data.suggestions.length > 0 && (
        <>
          <div style={sectionLabel}>改进建议</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {data.suggestions.map((s, i) => (
              <div
                key={i}
                style={{
                  fontSize: 12,
                  padding: '8px 10px',
                  borderRadius: 6,
                  backgroundColor: 'var(--rf-info-bg)',
                  border: '1px solid rgba(59, 130, 246, 0.2)',
                  color: 'var(--rf-text)',
                  lineHeight: 1.5,
                }}
              >
                <MD>{s}</MD>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function DecideResult({ data }: { data: DecideOutput }) {
  return (
    <div>
      <div
        style={{
          padding: '14px 16px',
          borderRadius: 8,
          backgroundColor: 'var(--rf-success-bg)',
          border: '1px solid var(--rf-success)',
          marginBottom: 12,
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--rf-success)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 6 }}>
          推荐方向
        </div>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--rf-text)', lineHeight: 1.45 }}>
          <MD>{data.recommendation}</MD>
        </div>
      </div>

      <div style={sectionLabel}>推荐理由</div>
      <MDCard>{data.reasoning}</MDCard>

      <div style={sectionLabel}>风险</div>
      <div style={tagList}>
        {data.risks?.map((r, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-error-bg)', color: 'var(--rf-error)' }}>
            {r}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>应对措施</div>
      <div style={tagList}>
        {data.mitigations?.map((m, i) => (
          <span key={i} style={{ ...tag, backgroundColor: 'var(--rf-info-bg)', color: 'var(--rf-info)' }}>
            {m}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>下一步行动</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {data.nextSteps?.map((s, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              gap: 8,
              fontSize: 12,
              color: 'var(--rf-text)',
              lineHeight: 1.55,
            }}
          >
            <span
              style={{
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 18,
                height: 18,
                borderRadius: '50%',
                backgroundColor: 'var(--rf-success-bg)',
                color: 'var(--rf-success)',
                fontSize: 10,
                fontWeight: 600,
              }}
            >
              {i + 1}
            </span>
            <div style={{ flex: 1 }}>
              <MD>{s}</MD>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
