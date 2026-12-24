import type { SessionEventItem } from '@/features/operate/api';

/** Generated context summaries use a reserved native message identity, not user text matching. */
export function isInternalContextSummary(event: SessionEventItem): boolean {
  const meta = event.frameworkMeta as { message_id?: string; public_event?: { payload?: { item?: { id?: string } } } } | undefined;
  const id = meta?.public_event?.payload?.item?.id ?? meta?.message_id;
  return typeof id === 'string' && id.startsWith('item___compaction_summary__:');
}

/** A message, tool result, or text delta can arrive while the turn is still running. */
export function finishesConversationTurn(event: Pick<SessionEventItem, 'eventType'>): boolean {
  return /^(turn|endpoint)\.(completed|failed|cancelled)$|^session\.(status_idle|status_terminated|interrupted|error)$/.test(
    (event.eventType || '').toLowerCase(),
  );
}

/** Only surface an error for the current user turn; keep it visible after status events. */
export function conversationTurnError(events: SessionEventItem[]): string {
  const latestUserSeq = Math.max(0, ...events.filter(event => event.role === 'user' && !isInternalContextSummary(event)).map(event => event.seq ?? 0));
  const failures = events.filter(event => (event.seq ?? 0) > latestUserSeq &&
    /^(session\.error|(turn|endpoint)\.failed)$/.test(event.eventType || ''));
  const ordered = failures.sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
  return ordered.map(conversationEventError).find(Boolean) || (ordered.length ? 'Agent execution failed' : '');
}

/** Reconcile only the current submission, including attachment-only user messages. */
export function hasCommittedUserInput(events: SessionEventItem[], after: number): boolean {
  return events.some(event => (event.seq ?? 0) > after && event.role === 'user' &&
    !isInternalContextSummary(event) && /^(user\.message|input\.applied)$/.test(event.eventType || ''));
}

/** Empty terminal envelopes must not overwrite an earlier diagnostic. */
export function conversationEventError(event: SessionEventItem): string {
  const metadata = event.frameworkMeta as { error?: { message?: string; code?: string } } | undefined;
  return event.content?.trim() || metadata?.error?.message || metadata?.error?.code || '';
}
