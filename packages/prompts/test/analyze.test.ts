import { describe, it, expect } from 'bun:test';
import { buildAnalyzePrompt } from '../src/analyze';

describe('buildAnalyzePrompt', () => {
  const inputs = [
    { type: 'paper', source: 'arxiv', content: 'Test paper content about ML.' },
  ];

  it('returns array with system and user messages', () => {
    const messages = buildAnalyzePrompt(inputs);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
  });

  it('uses custom prompt when provided', () => {
    const custom = 'Custom system prompt for analysis';
    const messages = buildAnalyzePrompt(inputs, custom);
    expect(messages[0].content).toBe(custom);
  });

  it('uses default prompt when no custom prompt', () => {
    const messages = buildAnalyzePrompt(inputs);
    expect(messages[0].content).toContain('科研论文分析专家');
  });

  it('includes full content in user message', () => {
    const longInput = {
      type: 'paper',
      source: 'test',
      content: 'A'.repeat(10_000),
    };
    const messages = buildAnalyzePrompt([longInput]);
    expect(messages[1].content).toContain(longInput.content);
  });
});
