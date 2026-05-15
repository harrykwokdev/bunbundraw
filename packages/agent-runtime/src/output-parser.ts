export function parseLLMOutput(raw: string): unknown {
  if (!raw || typeof raw !== 'string') return null;

  const trimmed = raw.trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    console.warn('[output-parser] Direct JSON.parse failed, attempting fallback extraction');
  }

  const jsonBlockMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (jsonBlockMatch) {
    try {
      return JSON.parse(jsonBlockMatch[1].trim());
    } catch {
      console.warn('[output-parser] JSON block extraction failed');
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');

  if (firstBrace !== -1 || firstBracket !== -1) {
    let start = -1;
    if (firstBrace === -1) start = firstBracket;
    else if (firstBracket === -1) start = firstBrace;
    else start = Math.min(firstBrace, firstBracket);

    if (start !== -1) {
      let depth = 0;
      for (let i = start; i < trimmed.length; i++) {
        if (trimmed[i] === '{' || trimmed[i] === '[') depth++;
        else if (trimmed[i] === '}' || trimmed[i] === ']') depth--;
        if (depth === 0) {
          try {
            return JSON.parse(trimmed.slice(start, i + 1));
          } catch {
            console.warn('[output-parser] Bracket-matched JSON extraction failed');
            break;
          }
        }
      }
    }
  }

  return null;
}

export interface AnalyzeOutput {
  coreProblem: string;
  methodology: string;
  contributions: string[];
  limitations: string[];
  summary: string;
}

export interface SummarizeOutput {
  synthesis: string;
  themes: string[];
  gaps: string[];
  comparisons: { aspect: string; findings: string }[];
}

export interface IdeaItem {
  title: string;
  description: string;
  novelty: string;
  feasibility: string;
  sources: string[];
}

export interface EvaluateItem {
  ideaTitle: string;
  scores: {
    novelty: number;
    feasibility: number;
    dataAvailability: number;
    workload: number;
    impact: number;
  };
  totalScore: number;
  reasoning: string;
}

export interface DecideOutput {
  recommendation: string;
  reasoning: string;
  risks: string[];
  mitigations: string[];
  nextSteps: string[];
}

export interface CriticOutput {
  overall: number;
  scores: Record<string, number>;
  issues: string[];
  suggestions: string[];
  passes: boolean;
  verdict?: string;
}

export function getOutputSummary(moduleType: string, parsed: unknown): string {
  if (!parsed || typeof parsed !== 'object') return '';

  if (moduleType === 'analyze') {
    const d = parsed as AnalyzeOutput;
    return d.summary || d.coreProblem || '';
  }
  if (moduleType === 'summarize') {
    const d = parsed as SummarizeOutput;
    return d.synthesis || '';
  }
  if (moduleType === 'idea-gen') {
    const arr = parsed as IdeaItem[];
    if (Array.isArray(arr) && arr.length > 0) {
      return `${arr.length} 个研究方向: ${arr.map((i) => i.title).join(', ')}`;
    }
  }
  if (moduleType === 'evaluate') {
    const arr = parsed as EvaluateItem[];
    if (Array.isArray(arr) && arr.length > 0) {
      return `评分范围: ${Math.min(...arr.map((i) => i.totalScore))}~${Math.max(...arr.map((i) => i.totalScore))} 分`;
    }
  }
  if (moduleType === 'decide') {
    const d = parsed as DecideOutput;
    return d.recommendation || '';
  }
  if (moduleType === 'ask') {
    return typeof parsed === 'string' ? parsed : '';
  }
  if (moduleType === 'critic') {
    const d = parsed as CriticOutput;
    if (typeof d?.overall === 'number') {
      return `${d.overall.toFixed(1)}/10 · ${d.passes ? '通过' : '未通过'}${d.verdict ? ' · ' + d.verdict : ''}`;
    }
  }
  return '';
}
