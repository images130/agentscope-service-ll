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

import { runtimeEventsToMessages } from '@/features/conversation/adapters';
import type { SessionEventItem } from '../api';

export const HISTORY_PAGE_SIZE = 500;
const MAX_PAGES = 20;

/** Read by visible messages, since one streamed reply can span many event pages. */
export async function readMessageHistory(
  fetchPage: (before?: number | string) => Promise<{ events: SessionEventItem[] }>,
  minimumMessages: number,
  before?: number | string,
  isCurrent: () => boolean = () => true,
) {
  let events: SessionEventItem[] = [];
  let hasEarlier = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await fetchPage(before);
    if (!isCurrent()) return { events: [], hasEarlier: false };
    const incoming = result.events || [];
    const oldest = incoming[0];
    const next = oldest?.seq ?? oldest?.occurredAt;
    if (next == null || next === before) break;
    events = [...incoming, ...events];
    hasEarlier = incoming.length >= HISTORY_PAGE_SIZE && oldest?.seq !== 1;
    const count = runtimeEventsToMessages(events).filter(message =>
      ['user', 'assistant'].includes(message.role) &&
      message.blocks.some(block => block.kind === 'text' && !!block.text),
    ).length;
    if (!hasEarlier || count >= minimumMessages) break;
    before = next;
  }
  return { events, hasEarlier };
}
