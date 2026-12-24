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

import { afterEach, expect, it, vi } from 'vitest';
import { chatSubmissionError, sendChatTurn, type ChatAttachment } from './chats';
vi.mock('@/lib/apiClient', () => ({ api: {}, apiFetch: vi.fn() }));
import { apiFetch } from '@/lib/apiClient';
afterEach(() => vi.resetAllMocks());

it('keeps uploaded file IDs on a failed send and reuses them on retry', async () => {
  const request = vi.mocked(apiFetch);
  request.mockResolvedValueOnce({ file_id: 'file-a', name: 'note.txt', media_type: 'text/plain' })
    .mockRejectedValueOnce(new Error('temporarily unavailable')).mockResolvedValueOnce({ status: 'running' });
  const attachments: ChatAttachment[] = [{ id: 'stable-upload', file: new File(['source fact'], 'note.txt', { type: 'text/plain' }) }];
  await expect(sendChatTurn('chat-a', '', attachments, 'stable-turn')).rejects.toThrow('temporarily unavailable');
  await sendChatTurn('chat-a', '', attachments, 'stable-turn');
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[0][0]).toBe('/api/v1/chats/chat-a/files');
  for (const index of [1, 2]) {
    expect(request.mock.calls[index][1]?.headers).toEqual({ 'Idempotency-Key': 'stable-turn' });
    expect(JSON.parse(request.mock.calls[index][1]?.body as string)).toEqual({ message: '', fileIds: ['file-a'] });
  }
});
it('unwraps nested native validation errors', () => {
  expect(chatSubmissionError(new Error(JSON.stringify({ error: JSON.stringify({ detail: 'No readable text found.' }) })))).toBe('No readable text found.');
});
