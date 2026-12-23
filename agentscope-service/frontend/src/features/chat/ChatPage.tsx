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

import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, ExternalLink, MessageSquare, MoreHorizontal, Pin, PinOff, Plus, Trash2 } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  createChat,
  deleteChat,
  listChatAgents,
  listChats,
  sendChatTurn,
  updateChat,
  type Chat,
  type ChatStatus,
} from '@/api/chats';
import { getRoles } from '@/api/auth';
import { useControlPlaneScope } from '@/app/ScopeContext';
import { Page, PageHeader } from '@/components/Page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConversationSurface } from '@/features/conversation/ConversationSurface';
import { runtimeEventsToConversation, runtimeEventsToMessages } from '@/features/conversation/adapters';
import type { ConversationMessage } from '@/features/conversation/model';
import { finishesConversationTurn } from '@/features/conversation/turnState';
import { useSessionEvents } from '@/features/operate/lib/useSessionEvents';
import { formatRelative } from '@/lib/format';

function firstTitle(message: string): string {
  const value = message.trim().replace(/\s+/g, ' ');
  return value.length > 64 ? `${value.slice(0, 61)}…` : value;
}

function ChatListItem({ chat, selected, disabled, onSelect, onDelete, onRestore }: {
  chat: Chat; selected: boolean; disabled: boolean; onSelect: () => void;
  onDelete: () => void; onRestore: () => void;
}) {
  const { t: translate } = useTranslation();
  const [open, setOpen] = useState(false);
  return <DropdownMenu.Root open={open} onOpenChange={setOpen}>
    <div className={`flex items-center rounded-xl ${selected ? 'bg-indigo-50 text-indigo-950' : 'hover:bg-muted/60'}`}
      onContextMenu={event => { event.preventDefault(); setOpen(true); }}
      onKeyDown={event => { if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') { event.preventDefault(); setOpen(true); } }}>
      <button type="button" onClick={onSelect} className="min-w-0 flex-1 px-3 py-3 text-left">
        <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{chat.title}</span>{chat.pinned && <Pin className="h-3.5 w-3.5" />}</div>
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground"><span className="truncate">{chat.agentName}</span><span className="shrink-0">{formatRelative(chat.updatedAt)}</span></div>
      </button>
      <DropdownMenu.Trigger asChild><button type="button" className="mr-1 rounded p-2 hover:bg-white" aria-label={translate("More actions for {{value0}}", { value0: (chat.title) })}><MoreHorizontal className="h-4 w-4" /></button></DropdownMenu.Trigger>
    </div>
    <DropdownMenu.Portal><DropdownMenu.Content sideOffset={4} align="end" className="z-[100] min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
      {chat.status === 'deleted'
        ? <DropdownMenu.Item disabled={disabled} onSelect={onRestore} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-accent"><ArchiveRestore className="h-4 w-4" />{translate("Restore chat")}</DropdownMenu.Item>
        : <DropdownMenu.Item disabled={disabled} onSelect={onDelete} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm text-red-700 outline-none focus:bg-red-50"><Trash2 className="h-4 w-4" />{translate("Delete chat")}</DropdownMenu.Item>}
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

function ChatWorkspace({ chat, onChanged, initialDraft = '' }: { chat: Chat; onChanged: (chat?: Chat) => void; initialDraft?: string }) {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const roles = getRoles().map(role => role.toLowerCase());
  const canInspectSession = roles.includes('admin') || roles.includes('operator');
  const queryClient = useQueryClient();
  const [message, setMessage] = useState(initialDraft);
  const [pending, setPending] = useState(false);
  const [pendingAfter, setPendingAfter] = useState(0);
  const [pendingMessage, setPendingMessage] = useState('');
  const [error, setError] = useState('');
  const timeline = useSessionEvents(chat.sessionId, { chatId: chat.id, enabled: true });
  const messages = runtimeEventsToMessages(timeline.events);
  const events = runtimeEventsToConversation(timeline.events);
  const latestUserSeq = Math.max(0, ...timeline.events.filter(event => event.role === 'user').map(event => event.seq ?? 0));
  const latestTerminalSeq = Math.max(0, ...timeline.events.filter(finishesConversationTurn).map(event => event.seq ?? 0));
  const runtimeBusy = latestUserSeq > latestTerminalSeq;

  useEffect(() => {
    setMessage(initialDraft);
    setPending(false);
    setPendingMessage('');
    setError('');
  }, [chat.id, initialDraft]);

  useEffect(() => {
    if (!pending) return;
    const finished = timeline.events.some((event) => {
      const seq = event.seq ?? 0;
      return seq > pendingAfter && finishesConversationTurn(event);
    });
    if (finished) {
      setPending(false);
      setPendingMessage('');
      void queryClient.invalidateQueries({ queryKey: ['chats'] });
    }
  }, [pending, pendingAfter, queryClient, timeline.events]);

  const optimistic: ConversationMessage[] = pendingMessage &&
    !messages.some(item => item.role === 'user' && item.blocks.some(block => block.text === pendingMessage))
    ? [{
      id: `pending-${chat.id}`,
      role: 'user',
      blocks: [{ id: `pending-text-${chat.id}`, kind: 'text', text: pendingMessage }],
      occurredAt: new Date().toISOString(),
      state: 'complete',
    }]
    : [];

  async function submit(value: string) {
    if (!value.trim() || pending || runtimeBusy) return;
    const after = Math.max(0, ...timeline.events.map(event => event.seq ?? 0));
    setPendingAfter(after);
    setPendingMessage(value.trim());
    setPending(true);
    setError('');
    try {
      await sendChatTurn(chat.id, value.trim());
      setMessage('');
      await timeline.refresh();
    } catch (cause) {
      setPending(false);
      setPendingMessage('');
      setError(cause instanceof Error ? cause.message : 'Failed to send message');
    }
  }

  const change = useMutation({
    mutationFn: (patch: { pinned?: boolean; status?: 'active' | 'archived' }) => updateChat(chat, patch),
    onSuccess: ({ chat: value }) => {
      void queryClient.invalidateQueries({ queryKey: ['chats'] });
      onChanged(value.status === 'archived' ? undefined : value);
    },
  });

  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold">{chat.title}</h2>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <span>{chat.agentName}</span><Badge>{translate(chat.status)}</Badge>
          <span>{translate("Updated {{value0}}", { value0: (formatRelative(chat.updatedAt)) })}</span>
        </div>
      </div>
      <div className="flex gap-2">
        {canInspectSession && <Button asChild size="sm" variant="outline"><Link to={scope.scopedPath(`/work/sessions/${encodeURIComponent(chat.sessionId)}`)}>{translate("Session diagnostics")}<ExternalLink className="h-3.5 w-3.5" /></Link></Button>}
        <Button asChild size="sm" variant="outline"><Link to={scope.scopedPath(`/work/issues?new=1&fromChat=${encodeURIComponent(chat.id)}&title=${encodeURIComponent(chat.title)}&description=${encodeURIComponent(`Created from Chat with ${chat.agentName}.`)}`)}>{translate("Create issue")}</Link></Button>
        <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate({ pinned: !chat.pinned })}>
          {chat.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}{chat.pinned ? translate("Unpin") : translate("Pin")}
        </Button>
        <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate({ status: chat.status !== 'active' ? 'active' : 'archived' })}>
          {chat.status !== 'active' ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}{chat.status !== 'active' ? translate("Restore") : translate("Archive")}
        </Button>
      </div>
    </div>
    <ConversationSurface
      className="min-h-[28rem] max-h-[calc(100dvh-15rem)]"
      messages={[...messages, ...optimistic]}
      events={events}
      source="personal chat"
      loading={timeline.loading}
      error={error || timeline.error}
      emptyMessage={translate("Start a personal conversation with {{value0}}. This Chat is separate from Issues.", { value0: (chat.agentName) })}
      composer={chat.status === 'active' ? {
        value: message,
        onChange: setMessage,
        onSubmit: submit,
        busy: pending || runtimeBusy,
        disabled: pending || runtimeBusy,
        placeholder: pending || runtimeBusy ? translate("{{value0}} is working…", { value0: (chat.agentName) }) : translate("Message {{value0}}…", { value0: (chat.agentName) }),
      } : undefined}
      hasEarlierMessages={timeline.hasEarlier}
      loadingEarlierMessages={timeline.loadingEarlier}
      onLoadEarlierMessages={() => void timeline.loadEarlier()}
      hasEarlierEvents={timeline.hasEarlier}
      loadingEarlierEvents={timeline.loadingEarlier}
      onLoadEarlierEvents={() => void timeline.loadEarlier()}
    />
  </div>;
}

export default function ChatPage() {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<ChatStatus>('active');
  const [agentId, setAgentId] = useState(params.get('agent') ?? '');
  const [draft, setDraft] = useState('');
  const [retryDraft, setRetryDraft] = useState<{ chatId: string; text: string }>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const chats = useQuery({
    queryKey: ['chats', scope.tenant, scope.namespace, view],
    queryFn: () => listChats(scope.tenant, scope.namespace, view),
  });
  const agents = useQuery({
    queryKey: ['chat-agents', scope.tenant, scope.namespace],
    queryFn: () => listChatAgents(scope.tenant, scope.namespace),
  });
  const chatId = params.get('chat') ?? '';
  const newMode = params.get('new') === '1';
  const selected = useMemo(() => chats.data?.items.find(item => item.id === chatId), [chatId, chats.data?.items]);

  useEffect(() => {
    if (!chatId && !newMode && !params.get('agent') && chats.data?.items[0]) {
      const next = new URLSearchParams(params);
      next.set('chat', chats.data.items[0].id);
      setParams(next, { replace: true });
    }
  }, [chatId, chats.data?.items, newMode, params, setParams]);

  function select(chat?: Chat, startNew = false) {
    setError('');
    setRetryDraft(undefined);
    const next = new URLSearchParams(params);
    if (chat) {
      next.delete('agent');
      next.delete('new');
      next.set('chat', chat.id);
    } else {
      next.delete('chat');
      if (startNew) next.set('new', '1');
      else next.delete('new');
    }
    setParams(next);
  }

  const remove = useMutation({
    mutationFn: (chat: Chat) => deleteChat(chat),
    onSuccess: async (_, chat) => {
      queryClient.setQueriesData<{ items: Chat[] }>({ queryKey: ['chats'] }, data => data && ({ ...data, items: data.items.filter(item => item.id !== chat.id) }));
      if (chat.id === chatId) select();
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['chats'] });
    },
    onError: cause => setError(cause instanceof Error ? cause.message : 'Unable to delete Chat'),
  });
  const restore = useMutation({
    mutationFn: (chat: Chat) => updateChat(chat, { status: 'active' }),
    onSuccess: async (_, chat) => {
      queryClient.setQueriesData<{ items: Chat[] }>({ queryKey: ['chats'] }, data => data && ({ ...data, items: data.items.filter(item => item.id !== chat.id) }));
      select();
      await queryClient.invalidateQueries({ queryKey: ['chats'] });
    },
    onError: cause => setError(cause instanceof Error ? cause.message : 'Unable to restore Chat'),
  });

  async function start(value: string) {
    if (!agentId || !value.trim() || creating) return;
    setCreating(true);
    setError('');
    let created: Chat | undefined;
    try {
      const result = await createChat({ tenant: scope.tenant, namespace: scope.namespace, agentId, title: firstTitle(value) });
      created = result.chat;
      await sendChatTurn(result.chat.id, value.trim());
      await queryClient.invalidateQueries({ queryKey: ['chats'] });
      setDraft('');
      select(result.chat);
    } catch (cause) {
      if (created) {
        await queryClient.invalidateQueries({ queryKey: ['chats'] });
        select(created);
        setRetryDraft({ chatId: created.id, text: value });
        setDraft('');
      }
      setError(cause instanceof Error ? cause.message : 'Failed to start Chat');
    } finally {
      setCreating(false);
    }
  }

  const availableAgents = agents.data?.items ?? [];
  const chosenAgent = availableAgents.find(agent => agent.id === agentId);
  return <Page className="max-w-[1600px] space-y-5">
    <PageHeader title={translate("Chat")} description={translate("Personal, multi-turn conversations with an Agent. Create an Issue when work needs shared ownership and tracking.")} actions={
      <Button onClick={() => select(undefined, true)}><Plus className="h-4 w-4" />{translate("New chat")}</Button>
    } />
    {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="rounded-xl border border-slate-200 bg-white p-2.5 lg:min-h-[32rem]">
        <div className="mb-3 flex rounded-lg bg-muted p-1">
          {(['active', 'archived', 'deleted'] as const).map(status => <button key={status} type="button" className={`flex-1 rounded-md px-2 py-1.5 text-sm capitalize ${view === status ? 'bg-white shadow-sm' : 'text-muted-foreground'}`} onClick={() => { setView(status); select(); }}>{translate(status)}</button>)}
        </div>
        {view === 'deleted' && <p className="px-3 py-2 text-xs text-muted-foreground">{translate("Deleted chats can be restored; execution diagnostics are retained.")}</p>}
        <div className="space-y-1">
          {(chats.data?.items ?? []).map(chat => <ChatListItem key={chat.id} chat={chat} selected={chat.id === chatId}
            disabled={remove.isPending || restore.isPending} onSelect={() => select(chat)}
            onDelete={() => remove.mutate(chat)} onRestore={() => restore.mutate(chat)} />)}
          {!chats.isLoading && !(chats.data?.items ?? []).length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">{translate("No {{value0}} chats.", { value0: translate(view) })}</p>}
        </div>
      </aside>
      {selected ? <ChatWorkspace key={selected.id} chat={selected} onChanged={select} initialDraft={retryDraft?.chatId === selected.id ? retryDraft.text : ''} /> : <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div><h2 className="text-lg font-semibold">{translate("Start a new chat")}</h2><p className="mt-1 text-sm text-muted-foreground">{translate("Choose one conversation-capable Agent. Team and Workflow work should start from an Issue.")}</p></div>
        {availableAgents.length > 0 && <label className="grid max-w-xl gap-1.5 text-sm">{translate("Agent")}<select className="h-11 rounded-lg border bg-background px-3" value={agentId} onChange={event => setAgentId(event.target.value)}>
          <option value="">{translate("Choose an Agent…")}</option>
          {availableAgents.map(agent => <option key={agent.id} value={agent.id} disabled={agent.capability.state !== 'available'}>{agent.name}{agent.capability.state === 'available' ? '' : ` — ${agent.capability.state}`}</option>)}
        </select></label>}
        {chosenAgent && <div className="max-w-xl rounded-xl border p-4 text-sm"><div className="flex items-center gap-2"><MessageSquare className="h-4 w-4" /><strong>{chosenAgent.name}</strong><Badge tone={chosenAgent.capability.state === 'available' ? 'success' : 'warning'}>{translate(chosenAgent.capability.state)}</Badge></div><p className="mt-2 text-muted-foreground">{chosenAgent.description || chosenAgent.capability.reason}</p></div>}
        {availableAgents.length ? <ConversationSurface
          className="min-h-[28rem]"
          messages={[]}
          events={[]}
          source="new personal chat"
          emptyMessage={agentId ? translate("Send the first message to create this Chat.") : translate("Choose an Agent to begin.")}
          composer={{ value: draft, onChange: setDraft, onSubmit: start, busy: creating, disabled: creating || !agentId || chosenAgent?.capability.state !== 'available', placeholder: translate("What would you like to work through?") }}
        /> : !agents.isLoading && <div className="flex min-h-[24rem] flex-col items-center justify-center rounded-lg bg-slate-50/70 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500"><MessageSquare className="h-6 w-6" strokeWidth={1.5} /></div>
          <h3 className="mt-5 text-sm font-semibold text-slate-800">{translate("No conversation-capable Agents")}</h3>
          <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">{translate("Connect a runtime and configure an Agent with conversation support first.")}</p>
          <Button asChild variant="outline" size="sm" className="mt-5"><Link to={scope.scopedPath('/agent-center/agents')}>{translate("Manage agents")}</Link></Button>
        </div>}
      </div>}
    </div>
  </Page>;
}
