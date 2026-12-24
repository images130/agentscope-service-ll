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

import { api, apiFetch } from '@/lib/apiClient';

export type ChatStatus = 'active' | 'archived' | 'deleted';

export interface Chat {
  id: string;
  tenant: string;
  namespace: string;
  creatorRef: string;
  agentId: string;
  agentName: string;
  sessionId: string;
  runtimeSessionId: string;
  title: string;
  status: ChatStatus;
  pinned: boolean;
  lastReadSeq: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatAgent {
  id: string;
  name: string;
  description?: string;
  capability: { state: string; reason: string };
}

export const listChats = (tenant: string, namespace: string, view: ChatStatus = 'active') =>
  api.get<{ items: Chat[] }>(`/api/v1/chats?tenant=${encodeURIComponent(tenant)}&namespace=${encodeURIComponent(namespace)}${view === 'active' ? '' : `&${view}=true`}`);

export const deleteChat = (chat: Chat) =>
  api.delete<{ chat: Chat }>(`/api/v1/chats/${encodeURIComponent(chat.id)}`);

export const listChatAgents = (tenant: string, namespace: string) =>
  api.get<{ items: ChatAgent[] }>(`/api/v1/chat-agents?tenant=${encodeURIComponent(tenant)}&namespace=${encodeURIComponent(namespace)}`);

export const createChat = (body: { tenant: string; namespace: string; agentId: string; title?: string }) =>
  api.post<{ chat: Chat }>('/api/v1/chats', body);

export const getChat = (id: string) =>
  api.get<{ chat: Chat }>(`/api/v1/chats/${encodeURIComponent(id)}`);

export const updateChat = (chat: Chat, patch: { title?: string; status?: ChatStatus; pinned?: boolean; lastReadSeq?: number }) =>
  api.patch<{ chat: Chat }>(`/api/v1/chats/${encodeURIComponent(chat.id)}`, { ...patch, version: chat.version });

export interface ChatAttachment {
  id: string;
  file: File;
  uploaded?: { file_id: string; name: string; media_type: string };
}

export async function sendChatTurn(id: string, message: string, attachments: ChatAttachment[] = [], key?: string) {
  for (const attachment of attachments) {
    if (!attachment.uploaded) attachment.uploaded = await apiFetch(`/api/v1/chats/${encodeURIComponent(id)}/files`, {
      method: 'POST', headers: { 'Idempotency-Key': attachment.id, 'X-File-Name': encodeURIComponent(attachment.file.name),
        'Content-Type': attachment.file.type || ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' } as Record<string, string>)[attachment.file.name.split('.').pop()!.toLowerCase()] || 'application/octet-stream' }, body: attachment.file,
    });
  }
  return apiFetch<Record<string, unknown>>(`/api/v1/chats/${encodeURIComponent(id)}/turns`, {
    method: 'POST', headers: key ? { 'Idempotency-Key': key } : {},
    body: JSON.stringify({ message, ...(attachments.length ? { fileIds: attachments.map(item => item.uploaded!.file_id) } : {}) }),
  });
}

/** Unwrap the control-plane and native API error envelopes for a readable composer alert. */
export function chatSubmissionError(cause: unknown): string {
  let message = cause instanceof Error ? cause.message : 'Failed to send message';
  for (let depth = 0; depth < 3; depth += 1) {
    try {
      const value = JSON.parse(message);
      const detail = value.detail || value.message || (typeof value.error === 'string' ? value.error : undefined);
      if (!detail) break;
      message = detail;
    } catch { break; }
  }
  return message;
}
