import type {
  AnalyzeOutput,
  SummarizeOutput,
  IdeaItem,
  EvaluateItem,
  DecideOutput,
} from '@researchflow/agent-runtime/output-parser';

const sectionLabel: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#334155',
  marginBottom: 4,
  marginTop: 10,
};

const bodyText: React.CSSProperties = {
  fontSize: 11,
  lineHeight: 1.6,
  color: '#475569',
};

const tagList: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
};

const tag: React.CSSProperties = {
  fontSize: 10,
  padding: '2px 8px',
  borderRadius: 4,
  backgroundColor: '#f1f5f9',
  color: '#475569',
  lineHeight: 1.4,
};

const scoreBar = (value: number, max = 10) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
    <div
      style={{
        flex: 1,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#f1f5f9',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          height: '100%',
          borderRadius: 3,
          width: `${(value / max) * 100}%`,
          backgroundColor: value >= 7 ? '#22c55e' : value >= 4 ? '#f59e0b' : '#ef4444',
          transition: 'width 0.3s',
        }}
      />
    </div>
    <span style={{ fontSize: 10, color: '#64748b', fontWeight: 600, minWidth: 24, textAlign: 'right' }}>
      {value}/{max}
    </span>
  </div>
);

export function AnalyzeResult({ data }: { data: AnalyzeOutput }) {
  return (
    <div>
      <div style={sectionLabel}>核心问题</div>
      <div style={bodyText}>{data.coreProblem}</div>

      <div style={sectionLabel}>方法论</div>
      <div style={bodyText}>{data.methodology}</div>

      <div style={sectionLabel}>学术贡献</div>
      <div style={tagList}>
        {data.contributions?.map((c, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#f0fdf4', color: '#166534' }}>
            {c}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>局限性</div>
      <div style={tagList}>
        {data.limitations?.map((l, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#fef2f2', color: '#991b1b' }}>
            {l}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>综合摘要</div>
      <div style={{ ...bodyText, padding: '8px 10px', backgroundColor: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0' }}>
        {data.summary}
      </div>
    </div>
  );
}

export function SummarizeResult({ data }: { data: SummarizeOutput }) {
  return (
    <div>
      <div style={sectionLabel}>综述概要</div>
      <div style={{ ...bodyText, padding: '8px 10px', backgroundColor: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0' }}>
        {data.synthesis}
      </div>

      <div style={sectionLabel}>共同主题</div>
      <div style={tagList}>
        {data.themes?.map((t, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#eff6ff', color: '#1e40af' }}>
            {t}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>研究空白</div>
      <div style={tagList}>
        {data.gaps?.map((g, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#fefce8', color: '#854d0e' }}>
            {g}
          </span>
        ))}
      </div>

      {data.comparisons?.length > 0 && (
        <>
          <div style={sectionLabel}>异同对比</div>
          {data.comparisons.map((c, i) => (
            <div key={i} style={{ marginBottom: 6, padding: '6px 10px', backgroundColor: '#f8fafc', borderRadius: 6, fontSize: 11, lineHeight: 1.5 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>{c.aspect}:</span>
              <span style={{ color: '#475569' }}> {c.findings}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function IdeaGenResult({ data }: { data: IdeaItem[] }) {
  if (!Array.isArray(data)) return null;
  return (
    <div>
      {data.map((idea, i) => (
        <div
          key={i}
          style={{
            marginBottom: 10,
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid #e2e8f0',
            backgroundColor: '#fafafa',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#1e293b', marginBottom: 4 }}>
            {i + 1}. {idea.title}
          </div>
          <div style={{ ...bodyText, marginBottom: 6 }}>{idea.description}</div>
          <div style={{ display: 'flex', gap: 8, fontSize: 10 }}>
            <span style={{ color: '#7c3aed' }}>新颖性: {idea.novelty}</span>
            <span style={{ color: '#2563eb' }}>可行性: {idea.feasibility}</span>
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
    <div>
      {sorted.map((item, i) => {
        const s = item.scores;
        return (
          <div
            key={i}
            style={{
              marginBottom: 10,
              padding: '10px 12px',
              borderRadius: 8,
              border: i === 0 ? '2px solid #22c55e' : '1px solid #e2e8f0',
              backgroundColor: i === 0 ? '#f0fdf4' : '#fafafa',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#1e293b' }}>{item.ideaTitle}</span>
              <span style={{
                fontSize: 14,
                fontWeight: 800,
                color: item.totalScore >= 7 ? '#22c55e' : item.totalScore >= 4 ? '#f59e0b' : '#ef4444',
              }}>
                {item.totalScore.toFixed(1)}
              </span>
            </div>

            {scoreBar(s.novelty)}
            {scoreBar(s.feasibility)}
            {scoreBar(s.dataAvailability)}
            {scoreBar(s.workload)}
            {scoreBar(s.impact)}

            <div style={{ ...bodyText, marginTop: 6, fontSize: 10 }}>{item.reasoning}</div>
          </div>
        );
      })}
    </div>
  );
}

export function DecideResult({ data }: { data: DecideOutput }) {
  return (
    <div>
      <div
        style={{
          padding: '12px 14px',
          borderRadius: 8,
          backgroundColor: '#f0fdf4',
          border: '2px solid #22c55e',
          marginBottom: 10,
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 600, color: '#16a34a', marginBottom: 4 }}>推荐方向</div>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#166534' }}>{data.recommendation}</div>
      </div>

      <div style={sectionLabel}>推荐理由</div>
      <div style={{ ...bodyText, padding: '8px 10px', backgroundColor: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0' }}>
        {data.reasoning}
      </div>

      <div style={sectionLabel}>风险</div>
      <div style={tagList}>
        {data.risks?.map((r, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#fef2f2', color: '#991b1b' }}>
            {r}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>应对措施</div>
      <div style={tagList}>
        {data.mitigations?.map((m, i) => (
          <span key={i} style={{ ...tag, backgroundColor: '#eff6ff', color: '#1e40af' }}>
            {m}
          </span>
        ))}
      </div>

      <div style={sectionLabel}>下一步行动</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {data.nextSteps?.map((s, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, fontSize: 11, color: '#475569', lineHeight: 1.5 }}>
            <span style={{ color: '#22c55e', fontWeight: 600 }}>{i + 1}.</span>
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}
