import { describe, it, expect } from 'bun:test';
import { parseLLMOutput } from '../src/output-parser';

describe('parseLLMOutput', () => {
  const validAnalyze = JSON.stringify({
    coreProblem: 'test',
    methodology: 'test',
    contributions: ['c1'],
    limitations: ['l1'],
    summary: 's',
  });

  const validSummarize = JSON.stringify({
    synthesis: 'test',
    themes: ['t1'],
    gaps: ['g1'],
    comparisons: [{ aspect: 'a', findings: 'f' }],
  });

  const validEvaluate = JSON.stringify([
    {
      ideaTitle: 'idea1',
      scores: { novelty: 8, feasibility: 7, dataAvailability: 6, workload: 5, impact: 8 },
      totalScore: 7.2,
      reasoning: 'reasons',
    },
  ]);

  const validDecide = JSON.stringify({
    recommendation: 'rec',
    reasoning: 'reasons',
    risks: ['r1'],
    mitigations: ['m1'],
    nextSteps: ['n1'],
  });

  const validIdeaGen = JSON.stringify([
    { title: 't', description: 'd', novelty: 'n', feasibility: 'f', sources: [] },
  ]);

  const validAsk = JSON.stringify({ question: 'q?', context: 'ctx' });

  it('parses valid JSON for analyze module type', () => {
    expect(parseLLMOutput(validAnalyze)).toEqual(JSON.parse(validAnalyze));
  });

  it('parses valid JSON for summarize module type', () => {
    expect(parseLLMOutput(validSummarize)).toEqual(JSON.parse(validSummarize));
  });

  it('parses valid JSON for evaluate module type', () => {
    expect(parseLLMOutput(validEvaluate)).toEqual(JSON.parse(validEvaluate));
  });

  it('parses valid JSON for decide module type', () => {
    expect(parseLLMOutput(validDecide)).toEqual(JSON.parse(validDecide));
  });

  it('parses valid JSON for idea-gen module type', () => {
    expect(parseLLMOutput(validIdeaGen)).toEqual(JSON.parse(validIdeaGen));
  });

  it('parses valid JSON for ask module type', () => {
    expect(parseLLMOutput(validAsk)).toEqual(JSON.parse(validAsk));
  });

  it('returns null for plain text', () => {
    expect(parseLLMOutput('This is just plain text with no JSON')).toBeNull();
  });

  it('parses JSON wrapped in markdown code blocks', () => {
    const wrapped = '```json\n' + validAnalyze + '\n```';
    expect(parseLLMOutput(wrapped)).toEqual(JSON.parse(validAnalyze));
  });

  it('parses JSON in code blocks without language tag', () => {
    const wrapped = '```\n' + validAnalyze + '\n```';
    expect(parseLLMOutput(wrapped)).toEqual(JSON.parse(validAnalyze));
  });

  it('returns null for malformed JSON', () => {
    expect(parseLLMOutput('{ "broken": ')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(parseLLMOutput('')).toBeNull();
  });
});
