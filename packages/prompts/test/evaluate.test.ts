import { describe, it, expect } from 'bun:test';
import { buildEvaluatePrompt } from '../src/evaluate';

describe('buildEvaluatePrompt', () => {
  const ideasText = 'Idea 1: Deep learning for X\nIdea 2: NLP for Y';

  it('returns array with system and user messages', () => {
    const messages = buildEvaluatePrompt(ideasText);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
  });

  it('uses custom prompt when provided', () => {
    const custom = 'Custom evaluator prompt';
    const messages = buildEvaluatePrompt(ideasText, undefined, custom);
    expect(messages[0].content).toBe(custom);
  });

  it('uses default prompt when no custom prompt', () => {
    const messages = buildEvaluatePrompt(ideasText);
    expect(messages[0].content).toContain('科研评审专家');
  });

  it('includes reference context when provided', () => {
    const messages = buildEvaluatePrompt(ideasText, 'Reference context here');
    expect(messages[1].content).toContain('Reference context here');
  });

  it('includes full ideas text in user message', () => {
    const longText = 'B'.repeat(10_000);
    const messages = buildEvaluatePrompt(longText);
    expect(messages[1].content).toContain(longText);
  });
});
