/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { describe, expect, it, vi } from 'vitest';
import { readMessageHistory } from './messageHistory';
import { runtimeEventsToMessages } from '@/features/conversation/adapters';
import type { SessionEventItem } from '../api';

function fixture(turns: number): SessionEventItem[] {
  const events: SessionEventItem[] = [];
  for (let turn = 0; turn < turns; turn += 1) {
    events.push({ seq: events.length + 1, eventType: 'user.message', role: 'user', content: `question ${turn}` });
    for (let n = 0; n < 600; n += 1) events.push({ seq: events.length + 1, eventType: 'event_delta' });
    events.push({ seq: events.length + 1, eventType: 'agent.message', role: 'assistant', content: `reply ${turn}` });
  }
  return events;
}

function reader(events: SessionEventItem[]) {
  return vi.fn(async (before?: string | number) => ({
    events: events.filter(event => before == null || event.seq! < Number(before)).slice(-500),
  }));
}

describe('message-aware history', () => {
  it('reads across streamed-event pages until real messages are available', async () => {
    const fetch = reader(fixture(5));
    const result = await readMessageHistory(fetch, 20);
    expect(runtimeEventsToMessages(result.events)).toHaveLength(10);
    expect(result.hasEarlier).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(7);
    expect(result.events[0].seq).toBe(1);
  });

  it('bounds each load and returns a cursor for older conversations', async () => {
    const fetch = reader(fixture(30));
    const first = await readMessageHistory(fetch, 20);
    expect(first.hasEarlier).toBe(true);
    expect(runtimeEventsToMessages(first.events).length).toBeGreaterThanOrEqual(20);
    const next = await readMessageHistory(fetch, 20, first.events[0].seq);
    expect(next.events[next.events.length - 1].seq).toBe(first.events[0].seq! - 1);
    expect(new Set([...next.events, ...first.events].map(event => event.seq)).size)
      .toBe(next.events.length + first.events.length);
  });

  it('stops at the safety bound for a very long stream without text messages', async () => {
    const fetch = reader(Array.from({ length: 12000 }, (_, index) => ({ seq: index + 1, eventType: 'event_delta' })));
    const result = await readMessageHistory(fetch, 20);
    expect(fetch).toHaveBeenCalledTimes(20);
    expect(result.events).toHaveLength(10000);
    expect(result.hasEarlier).toBe(true);
  });

  it('does not loop when the server repeats a page, and discards stale sessions', async () => {
    const fetch = vi.fn(async () => ({ events: fixture(1).slice(-500) }));
    await readMessageHistory(fetch, 20);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readMessageHistory(fetch, 20, undefined, () => false))
      .toEqual({ events: [], hasEarlier: false });
  });

  it('reports transport errors instead of silently hiding missing history', async () => {
    await expect(readMessageHistory(async () => { throw new Error('offline'); }, 20)).rejects.toThrow('offline');
  });
});
