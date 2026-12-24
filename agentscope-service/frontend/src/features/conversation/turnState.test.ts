import { describe, expect, it } from 'vitest';
import { conversationTurnError, finishesConversationTurn, hasCommittedUserInput } from './turnState';

describe('conversation turn completion', () => {
  it('keeps streaming and intermediate results busy', () => {
    for (const eventType of ['assistant.delta', 'assistant.message', 'agent.tool_result', 'span.model_request_end', 'turn.started']) {
      expect(finishesConversationTurn({ eventType })).toBe(false);
    }
  });
  it('accepts terminal events from all conversation transports', () => {
    for (const eventType of ['turn.completed', 'turn.failed', 'turn.cancelled', 'endpoint.failed', 'session.status_idle', 'session.error']) {
      expect(finishesConversationTurn({ eventType })).toBe(true);
    }
  });
});

describe('conversation runtime errors', () => {
  it('keeps the useful diagnostic when a blank failure follows it', () => {
    expect(conversationTurnError([{ seq: 1, eventType: 'session.error', content: 'budget exceeded' }, { seq: 2, eventType: 'turn.failed' }])).toBe('budget exceeded');
  });

  const failure = { seq: 3, eventType: 'session.error', role: 'system', frameworkMeta: { error: { message: 'context length exceeded' } } };
  it('shows a durable error even after the terminated event', () => {
    expect(conversationTurnError([{ seq: 1, role: 'user' }, failure, { seq: 4, eventType: 'session.status_terminated' }])).toBe('context length exceeded');
    expect(finishesConversationTurn(failure)).toBe(true);
  });
  it('does not show an older failure after another user turn', () => {
    expect(conversationTurnError([failure, { seq: 5, role: 'user' }])).toBe('');
  });
  it('uses the latest failure and its public content', () => {
    expect(conversationTurnError([{ seq: 6, eventType: 'turn.failed', content: 'connection refused' }, failure])).toBe('connection refused');
  });
});

 describe('pending user message reconciliation', () => {
  it('replaces text and attachment previews while the model is still running', () => {
    const history = [{ seq: 1, eventType: 'user.message', role: 'user', content: 'same text' }];
    expect(hasCommittedUserInput(history, 1)).toBe(false);
    expect(hasCommittedUserInput([...history, { seq: 2, role: 'user', eventType: 'user.message', content: 'same text\nattachment' }], 1)).toBe(true);
    expect(hasCommittedUserInput([...history, { seq: 2, role: 'user', eventType: 'user.message', content: '' }], 1)).toBe(true);
    expect(hasCommittedUserInput([...history, { seq: 2, role: 'user', eventType: 'user.message', frameworkMeta: { message_id: 'item___compaction_summary__:test' } }], 1)).toBe(false);
    expect(hasCommittedUserInput([...history, { seq: 2, role: 'assistant', eventType: 'assistant.delta' }], 1)).toBe(false);
  });
 });
