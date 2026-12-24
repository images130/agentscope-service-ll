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

/*
 * Copyright 2024-2026 the original author or authors.
 * Licensed under the Apache License, Version 2.0.
 */

import { useTranslation } from 'react-i18next';
import { Activity, Brain, Clock, Wrench, Bot, ChevronDown, ChevronRight, CircleAlert, Send, User, ArrowDown, Paperclip } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { presentEvent, durationLabel, record } from './eventPresentation';
import ReactMarkdown from 'react-markdown';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type {
  ConversationContentBlock,
  ConversationEvent,
  ConversationMessage,
} from './model';

export interface ConversationComposer {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void | Promise<void>;
  disabled?: boolean;
  busy?: boolean;
  placeholder?: string;
  attachments?: ReactNode;
  hasAttachments?: boolean;
  onFiles?: (files: File[]) => void;
}

export interface ConversationSurfaceProps {
  messages: ConversationMessage[];
  events: ConversationEvent[];
  source?: string;
  loading?: boolean;
  error?: string | null;
  className?: string;
  emptyMessage?: string;
  composer?: ConversationComposer;
  accessory?: ReactNode;
  headerActions?: ReactNode;
  onLoadEarlierMessages?: () => void;
  loadingEarlierMessages?: boolean;
  hasEarlierMessages?: boolean;
  onLoadEarlierEvents?: () => void;
  loadingEarlierEvents?: boolean;
  hasEarlierEvents?: boolean;
  defaultView?: 'conversation' | 'events';
}

function pretty(value: unknown): string {
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ToolBlock({ block }: { block: ConversationContentBlock }) {
  const { t: translate } = useTranslation();
  const [open, setOpen] = useState(false);
  const hasBody = true;
  const failed = ['error', 'failed', 'denied', 'interrupted'].includes(block.toolState || '');
  return (
    <div className={cn('overflow-hidden rounded-xl border bg-muted/20', failed ? 'border-red-300' : 'border-border')}>
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm hover:bg-muted/50"
        aria-expanded={open}
        onClick={() => hasBody && setOpen((value) => !value)}
      >
        {hasBody ? open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" /> : null}
        <Wrench className={cn('h-4 w-4 shrink-0', failed ? 'text-red-600' : 'text-slate-500')} />
        <span className="font-medium">{block.toolName || translate("Tool call")}</span>
        <Badge tone={failed ? 'danger' : block.result !== undefined ? 'success' : 'default'}>{failed ? translate(block.toolState || '') : block.result !== undefined ? translate("Completed") : block.toolState === 'unavailable' ? translate("Result not recorded") : translate("Awaiting result")}</Badge>
        {block.durationMs != null && <span className="ml-auto text-xs text-muted-foreground">{durationLabel(block.durationMs)}</span>}
      </button>
      {open && (
        <div className="grid gap-3 border-t border-border p-3">
          {(block.text || block.data != null) && (
            <section className="min-w-0">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{translate("Input")}</div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">{pretty(block.text || block.data)}</pre>
            </section>
          )}
          <section className="min-w-0">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{translate("Output")}</div>
            {block.result !== undefined ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">{pretty(block.result) || translate('(Empty result)')}</pre> : <p className="text-sm text-muted-foreground">{block.toolState === 'unavailable' ? translate("No result is present in the loaded history.") : translate("Waiting for result…")}</p>}
          </section>
          <div className="break-all text-xs text-muted-foreground">{block.eventSeq != null && translate("Events #{{value0}}{{value1}}", { value0: (block.eventSeq), value1: (block.resultSeq != null ? ` → #${block.resultSeq}` : '') })}{block.callId && <div>{translate("Call ID:")} <code>{block.callId}</code></div>}</div>
        </div>
      )}
    </div>
  );
}

function ProcessBlock({ block }: { block: ConversationContentBlock }) {
  const { t: translate } = useTranslation();
  const thinking = block.kind === 'thinking';
  if (!thinking) return <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" /><span>{block.toolState === 'running' ? translate("Requesting model…") : block.toolState === 'unavailable' ? translate("Model request · end not recorded") : translate("Model request finished")}</span>{block.durationMs != null && <span>· {durationLabel(block.durationMs)}</span>}</div>;
  return <details className="rounded-lg border border-violet-200 bg-violet-50/40 text-sm"><summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-violet-700"><Brain className="h-4 w-4" /><span className="font-medium">{translate("Thinking")}</span><ChevronDown className="ml-auto h-3.5 w-3.5" /></summary><div className="md-text max-h-80 overflow-auto border-t border-violet-100 px-4 py-3 leading-6 text-slate-600"><ReactMarkdown>{block.text || translate("No thinking text was recorded.")}</ReactMarkdown></div></details>;
}

function MessageRow({ message }: { message: ConversationMessage }) {
  const { t: translate } = useTranslation();
  const process = message.blocks.every(block => ['tool', 'thinking', 'model'].includes(block.kind));
  if (process) return <article className="ml-10 min-w-0 space-y-2" data-message-id={message.id}>{message.blocks.map(block => block.kind === 'tool' ? <ToolBlock key={block.id} block={block} /> : <ProcessBlock key={block.id} block={block} />)}{message.truncated && <p className="text-xs text-amber-700">{translate("Recorded content was truncated")}{message.originalSize ? translate("· original size {{value0}}", { value0: (message.originalSize) }) : ''}.</p>}</article>;
  const isUser = message.role === 'user';
  const isError = message.role === 'error';
  const Icon = isUser ? User : isError ? CircleAlert : Bot;
  return (
    <article className={cn('group flex gap-3', isUser && 'flex-row-reverse')} data-message-id={message.id}>
      <div className={cn('mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', isUser ? 'bg-indigo-100 text-indigo-700' : isError ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700')}>
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className={cn('min-w-0 w-full max-w-[90%]', isUser && 'text-right')}>
        <div className={cn('mb-1.5 flex items-center gap-2 text-xs text-muted-foreground', isUser && 'justify-end')}>
          <span className="font-medium capitalize">{translate(message.role || '')}</span>
          {message.turnIndex != null && <span>{translate("turn")} {message.turnIndex}</span>}
          {message.occurredAt && <span>{new Date(message.occurredAt).toLocaleTimeString()}</span>}
          {message.state === 'streaming' && <Badge tone="info">{translate("streaming")}</Badge>}
          {message.truncated && <Badge tone="danger">{translate("truncated")}{message.originalSize ? ` · ${message.originalSize} B` : ''}</Badge>}
        </div>
        <div className={cn('space-y-3 text-left', isUser && 'rounded-2xl rounded-tr-md bg-indigo-600 px-4 py-3 text-white', isError && 'rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800')}>
          {message.blocks.map((block) => {
            if (block.kind === 'thinking' || block.kind === 'model') return <ProcessBlock key={block.id} block={block} />;
            if (block.kind === 'tool') return <ToolBlock key={block.id} block={block} />;
            if (block.kind === 'image') return <img key={block.id} src={block.url} alt={translate("Attached image")} loading="lazy" className="max-h-80 max-w-full rounded-xl object-contain" />;
            if (block.kind === 'attachment') return <details key={block.id} className="rounded-lg border border-current/20 p-3"><summary className="cursor-pointer text-sm font-medium">{translate("Attached document")} · {block.name}</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-xs">{block.text}</pre></details>;
            if (block.kind === 'data') return <pre key={block.id} className="overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">{pretty(block.data)}</pre>;
            if (message.role === 'assistant') return <div key={block.id} className="md-text leading-7"><ReactMarkdown>{block.text || ''}</ReactMarkdown></div>;
            return <div key={block.id} className="whitespace-pre-wrap leading-6">{isError ? translate(block.text || '—') : block.text || '—'}</div>;
          })}
        </div>
      </div>
    </article>
  );
}

function EventRow({ event }: { event: ConversationEvent }) {
  const { t: translate } = useTranslation();
  const [open, setOpen] = useState(false);
  const info = presentEvent(event, translate);
  const raw = record(event.payload);
  const content = event.summary !== raw.toolName ? event.summary : undefined;
  return (
    <article className="relative pl-7" data-event-id={event.id}>
      <span className={cn('absolute left-[7px] top-5 h-2.5 w-2.5 rounded-full border-2 border-background ring-1 ring-border', event.category === 'error' ? 'bg-red-500' : 'bg-slate-400')} />
      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <button type="button" aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-3 text-left text-sm hover:bg-muted/40" onClick={() => setOpen(value => !value)}>
          {open ? <ChevronDown className="mt-1 h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={cn('font-medium', event.category === 'error' && 'text-red-600')}>{translate(info.title)}</span>
              {event.durationMs != null && <span className="text-xs text-muted-foreground">{durationLabel(event.durationMs)}</span>}
              <span className="text-xs text-muted-foreground">{translate(info.source)}</span>
              {event.occurredAt && <time dateTime={event.occurredAt} title={new Date(event.occurredAt).toLocaleString()} className="ml-auto text-xs text-muted-foreground">{new Date(event.occurredAt).toLocaleTimeString()}</time>}
            </div>
            {!open && content && <p className="mt-1 truncate text-muted-foreground">{content}</p>}
          </div>
        </button>
        {open && <div className="space-y-3 border-t border-border px-4 py-3 text-sm">
          {(event.tokensIn != null || event.tokensOut != null) && <p className="text-xs text-muted-foreground">{translate("Tokens · input")} {event.tokensIn ?? '—'} {translate("· output")} {event.tokensOut ?? '—'}</p>}
          {content && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">{pretty(content)}</pre>}
          {raw.toolInput != null && <details><summary className="cursor-pointer font-medium">{translate("Tool input")}</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{pretty(raw.toolInput)}</pre></details>}
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">{translate("Diagnostic details")}</summary>
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><code>{event.type}</code>{event.seq != null && <span>{translate("Event #")}{event.seq}</span>}</div>
              <dl className="space-y-2">{[...info.relations, ...info.diagnostics].map(item => <div key={item.label} className="grid gap-1 sm:grid-cols-[9rem_1fr]"><dt className="text-xs text-muted-foreground" title={translate(item.description)}>{translate(item.label)}</dt><dd className="min-w-0 break-all font-mono text-xs">{item.href ? <Link className="text-indigo-600 hover:underline" to={item.href}>{item.value} ↗</Link> : item.value}</dd></div>)}</dl>
              <details><summary className="cursor-pointer text-xs text-muted-foreground">{translate("Original JSON")}</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-3 font-mono text-xs text-slate-100">{pretty(event.payload)}</pre></details>
            </div>
          </details>
        </div>}
      </div>
    </article>
  );
}

export function ConversationSurface({
  messages,
  events,
  source,
  loading,
  error,
  className,
  emptyMessage = 'No messages yet.',
  composer,
  accessory,
  headerActions,
  onLoadEarlierMessages,
  loadingEarlierMessages,
  hasEarlierMessages,
  onLoadEarlierEvents,
  loadingEarlierEvents,
  hasEarlierEvents,
  defaultView = 'conversation',
}: ConversationSurfaceProps) {
  const { t: translate } = useTranslation();
  const [view, setView] = useState(defaultView);
  const [filter, setFilter] = useState('all');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [following, setFollowing] = useState(true);
  const earlierRequestRef = useRef(false);
  const anchorRef = useRef<{ id: string; top: number; first?: string } | null>(null);

  function loadEarlierMessages() {
    const node = scrollRef.current;
    if (!node || loadingEarlierMessages || earlierRequestRef.current || !onLoadEarlierMessages) return;
    const row = Array.from(node.querySelectorAll<HTMLElement>('[data-message-id]'))
      .find(item => item.getBoundingClientRect().bottom > node.getBoundingClientRect().top);
    if (row) anchorRef.current = { id: row.dataset.messageId!, top: row.getBoundingClientRect().top, first: messages[0]?.id };
    earlierRequestRef.current = true;
    followRef.current = false;
    setFollowing(false);
    onLoadEarlierMessages();
  }

  useEffect(() => {
    if (!loadingEarlierMessages) earlierRequestRef.current = false;
  }, [loadingEarlierMessages]);

  useLayoutEffect(() => {
    const node = scrollRef.current;
    const anchor = anchorRef.current;
    if (!node || !anchor || anchor.first === messages[0]?.id) return;
    const row = Array.from(node.querySelectorAll<HTMLElement>('[data-message-id]'))
      .find(item => item.dataset.messageId === anchor.id);
    if (row) node.scrollTop += row.getBoundingClientRect().top - anchor.top;
    anchorRef.current = null;
  }, [messages]);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }, [composer?.value]);
  const canSubmit = !!composer && !composer.disabled && !composer.busy && (!!composer.value.trim() || !!composer.hasAttachments);
  // Adapters supply chronological input. Preserve that order for stream-only
  // frames without a durable sequence; sorting them as seq=0 would move live
  // deltas above the restored history.
  const eventList = events.filter(event => filter === 'all' || event.category === filter);

  useEffect(() => {
    const node = scrollRef.current;
    if (view === 'conversation' && node && followRef.current) node.scrollTop = node.scrollHeight;
  }, [messages, accessory, view]);

  return (
    <section className={cn('flex min-h-[32rem] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm', className)}>
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <div className="flex rounded-lg bg-muted p-1">
          <button type="button" className={cn('rounded-md px-3 py-1.5 text-sm font-medium', view === 'conversation' ? 'bg-background shadow-sm' : 'text-muted-foreground')} onClick={() => setView('conversation')}>{translate("Conversation")} <span className="ml-1 text-xs opacity-60">{messages.length}</span></button>
          <button type="button" className={cn('rounded-md px-3 py-1.5 text-sm font-medium', view === 'events' ? 'bg-background shadow-sm' : 'text-muted-foreground')} onClick={() => setView('events')}><Activity className="mr-1 inline h-3.5 w-3.5" />{translate("Events")} <span className="ml-1 text-xs opacity-60">{events.length}</span></button>
        </div>
        {source && <Badge>{translate(source)}</Badge>}
        <span className="flex-1" />
        {headerActions}
      </header>

      {view === 'events' && <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-xs text-muted-foreground"><label className="flex items-center gap-2">{translate("Show")} <select aria-label={translate("Filter events")} className="rounded-md border border-border bg-background px-2 py-1.5 text-foreground" value={filter} onChange={e => setFilter(e.target.value)}>{['all', 'message', 'model', 'tool', 'turn', 'lifecycle', 'error', 'other'].map(value => <option key={value} value={value}>{value === 'all' ? translate("All events") : translate(value)}</option>)}</select></label><span>{eventList.length} / {events.length}</span></div>}
      {error && <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{translate(error)}</div>}

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50/50 px-4 py-5 sm:px-7"
        style={{ overflowAnchor: 'none' }}
        data-conversation-scroll
        onScroll={(event) => {
          const node = event.currentTarget;
          followRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 96;
          setFollowing(followRef.current);
          if (view === 'conversation' && node.scrollTop < 96 && !followRef.current && hasEarlierMessages && !error) loadEarlierMessages();
        }}
      >
        {view === 'conversation' ? (
          <div className="mx-auto max-w-4xl space-y-4">
            {hasEarlierMessages && <div className="text-center"><Button type="button" size="sm" variant="outline" disabled={loadingEarlierMessages} onClick={loadEarlierMessages}>{loadingEarlierMessages ? translate("Loading…") : translate("Load earlier messages")}</Button></div>}
            {loading && messages.length === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">{translate("Loading conversation…")}</p> : messages.length === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">{translate(emptyMessage || '')}</p> : messages.map((message) => <MessageRow key={message.id} message={message} />)}
            {accessory}
          </div>
        ) : (
          <div className="relative mx-auto max-w-5xl space-y-2 before:absolute before:bottom-4 before:left-3 before:top-4 before:w-px before:bg-border">
            {hasEarlierEvents && <div className="relative z-10 pb-2 text-center"><Button type="button" size="sm" variant="outline" disabled={loadingEarlierEvents} onClick={onLoadEarlierEvents}>{loadingEarlierEvents ? translate("Loading…") : translate("Load earlier events")}</Button></div>}
            {loading && eventList.length === 0 ? <p className="relative py-16 text-center text-sm text-muted-foreground">{translate("Loading events…")}</p> : eventList.length === 0 ? <p className="relative py-16 text-center text-sm text-muted-foreground">{translate("No events recorded.")}</p> : eventList.map((event) => <EventRow key={event.id} event={event} />)}
          </div>
        )}
      </div>

      {view === 'conversation' && !following && <div className="flex justify-center border-t border-border bg-background py-1.5"><Button type="button" size="sm" variant="ghost" onClick={() => {
        const node = scrollRef.current;
        if (node) node.scrollTop = node.scrollHeight;
        followRef.current = true;
        setFollowing(true);
      }}><ArrowDown className="h-3.5 w-3.5" />{translate("Jump to latest")}</Button></div>}
      {composer && (
        <form
          className="flex shrink-0 flex-wrap items-end gap-2 border-t border-border bg-background p-3.5"
          onDragOver={event => { if (composer.onFiles) event.preventDefault(); }}
          onDrop={event => { if (composer.onFiles) { event.preventDefault(); if (!composer.busy && !composer.disabled) composer.onFiles(Array.from(event.dataTransfer.files)); } }}
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) void composer.onSubmit(composer.value.trim());
          }}
        >
          {composer.attachments && <div className="w-full">{composer.attachments}</div>}
          {composer.onFiles && <>
            <input ref={fileInputRef} type="file" className="hidden" multiple accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json,.xml,.html,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.rtf,.log,.yaml,.yml" aria-label={translate("Attach files")} onChange={event => { composer.onFiles?.(Array.from(event.target.files || [])); event.target.value = ''; }} />
            <Button type="button" variant="ghost" size="icon" disabled={composer.busy || composer.disabled} aria-label={translate("Attach files")} title={translate("Attach files or paste an image")} onClick={() => fileInputRef.current?.click()}><Paperclip className="h-4 w-4" /></Button>
          </>}
          <textarea
            ref={inputRef}
            className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring disabled:bg-muted"
            rows={1}
            value={composer.value}
            onChange={(event) => composer.onChange(event.target.value)}
            onPaste={event => {
              const files = Array.from(event.clipboardData.files);
              if (files.length && composer.onFiles) { event.preventDefault(); composer.onFiles(files); }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canSubmit) void composer.onSubmit(composer.value.trim());
              }
            }}
            disabled={composer.disabled || composer.busy}
            placeholder={composer.placeholder || translate("Send a message…")}
          />
          <Button type="submit" size="icon" disabled={!canSubmit} aria-label={translate("Send message")}><Send className="h-4 w-4" /></Button>
        </form>
      )}
    </section>
  );
}
