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

/* Copyright 2024-2026 the original author or authors. Licensed under Apache-2.0. */
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getGroups } from '@/api/resourceAccess';
import { Link } from 'react-router-dom';
import { useControlPlaneScope } from '@/app/ScopeContext';
import { listTeams, type Team } from '@/api/collaboration';
import { AgentPicker } from '@/components/AgentPicker';
import {
  getChannelWorkSettings, saveChannelWorkSettings, createChannelPairing, getChannelWorkActivity,
  unlinkChannelIdentity, retryChannelDelivery, retryChannelIntake, unsubscribeChannelWork,
  type ChannelWorkSettings, type ChannelWorkTarget, type ChannelWorkActivity,
} from '@/api/channels';

const field = 'rounded-md border border-slate-300 bg-white p-2 text-sm';
const button = `${field} hover:bg-slate-50 disabled:opacity-50`;
const panel = 'my-4 rounded-xl border border-slate-200 bg-white p-5 space-y-4';
const states: Record<string, string> = { pending: 'Waiting to send', submitted: 'Awaiting platform receipt', provider_accepted: 'Accepted by platform', failed: 'send failed', cancelled: 'Permission or subscription revoked' };

export default function ChannelWorkPanel({ channelId, canConfigure }: { channelId: string; canConfigure: boolean }) {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const groups = useQuery({ queryKey: ['namespace-groups', scope.namespace], queryFn: () => getGroups(scope.namespace), enabled: canConfigure });
  const [config, setConfig] = useState<ChannelWorkSettings>();
  const [activity, setActivity] = useState<ChannelWorkActivity>();
  const [teams, setTeams] = useState<Team[]>([]);
  const [pairing, setPairing] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const canUse = scope.roles.some(r => ['member', 'developer', 'admin'].includes(r));
  async function refreshActivity() { setActivity(await getChannelWorkActivity(channelId)); }
  useEffect(() => {
    let active = true;
    Promise.all([getChannelWorkSettings(channelId), getChannelWorkActivity(channelId), listTeams(scope.tenant, scope.namespace)])
      .then(([settings, a, t]) => { if (active) { setConfig({ ...settings, defaultTarget: { targetType: settings.defaultTarget?.targetType || 'agent', targetRef: settings.defaultTarget?.targetRef || '' } }); setActivity(a); setTeams(t.items); } })
      .catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [channelId, scope.tenant, scope.namespace]);
  async function perform(action: () => Promise<unknown>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await refreshActivity(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  function target(value: ChannelWorkTarget, onChange: (v: ChannelWorkTarget) => void, label: string) {
    return <div className="flex flex-wrap gap-2 items-center">
      <select className={field} aria-label={translate('{{label}} type', { label: translate(label) })} value={value.targetType} disabled={!canConfigure}
        onChange={e => onChange({ targetType: e.target.value as 'agent' | 'team', targetRef: '' })}>
        <option value="agent">{translate("Agent")}</option><option value="team">{translate("Team")}</option>
      </select>
      {value.targetType === 'agent' ? <AgentPicker aria-label={translate(label || '')} value={value.targetRef} disabled={!canConfigure} onChange={v => onChange({ ...value, targetRef: v })} />
        : <select className={field} aria-label={translate(label || '')} value={value.targetRef} disabled={!canConfigure} onChange={e => onChange({ ...value, targetRef: e.target.value })}>
          <option value="">{translate("Choose a Team")}</option>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>}
    </div>;
  }
  return <>
    {error && <p role="alert" className="text-red-700">{translate(error)}</p>}
    {notice && <p role="status" className="text-green-700">{translate(notice || '')}</p>}
    <section className={panel}>
      <h2 className="font-semibold text-lg">{translate("My external account")}</h2>
      <p className="text-sm text-slate-600">{translate("Generate a pairing code and send the command in a direct chat with the bot. Pairing identifies your account; work permissions follow current namespace membership.")}</p>
      <div className="flex gap-2">
        <button className={button} disabled={busy || !canUse} onClick={() => void perform(async () => { const p = await createChannelPairing(channelId); setPairing(p.command); })}>{translate("Generate pairing code")}</button>
        <button className={button} disabled={busy || !activity?.identities.length} onClick={() => void perform(async () => { await unlinkChannelIdentity(channelId); setPairing(''); })}>{translate("Unlink my account")}</button>
      </div>
      {pairing && <div className="rounded bg-slate-50 p-3"><p className="text-sm mb-2">{translate("Valid for 10 minutes. Use only in a direct chat with the bot.")}</p><code className="break-all select-all">{pairing}</code></div>}
      {activity?.identities.map(i => <p className="text-sm break-all" key={`${i.accountId}:${i.senderId}`}>{translate("Organization")} {i.accountId} {translate("· User")} {i.senderId}</p>)}
    </section>
    {config && <section className={panel}>
      <h2 className="font-semibold text-lg">{translate("Work intake")}</h2>
      <p className="text-sm text-slate-600">{translate("Feishu can create and follow Issues and deliver ongoing results. Teams use orchestration. With work intake disabled, only paired accounts in personal namespaces can use direct chats.")}</p>
      <label className="flex gap-2"><input type="checkbox" checked={config.enabled} disabled={!canConfigure} onChange={e => setConfig({ ...config, enabled: e.target.checked })} />{translate("Enable work intake (Feishu)")}</label>
      <p className="text-sm font-medium">{translate("Default intake target")}</p>{target(config.defaultTarget, t => setConfig({ ...config, defaultTarget: t }), 'Default intake target')}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={config.allowGroupWork} disabled={!canConfigure} onChange={e => setConfig({ ...config, allowGroupWork: e.target.checked })} />{translate("Allow group intake; creators must explicitly share work with /new-shared")}</label>
      <p className="text-sm text-slate-600">{translate("Work created in direct chats is private by default. Group delivery requires work visible to namespace members and a group association by the creator. When a chat contains multiple work items, reply to a specific message or specify the Issue ID.")}</p>
      <h3 className="font-medium">{translate("Route by conversation")}</h3>
      {config.routes.map((r, i) => <div className="border rounded-lg p-3 space-y-2" key={i}>
        <div className="flex gap-2 flex-wrap">
          {(['accountId', 'peerId', 'threadId'] as const).map(k => <input key={k} className={field} aria-label={translate('Route {{number}} {{field}}', { number: i + 1, field: k })} placeholder={translate(k === 'accountId' ? 'Platform organization ID' : k === 'peerId' ? 'Conversation ID' : 'Thread ID (optional)')} value={r[k] || ''} disabled={!canConfigure} onChange={e => setConfig({ ...config, routes: config.routes.map((x, j) => i === j ? { ...x, [k]: e.target.value } : x) })} />)}
          <select className={field} aria-label={translate('Route {{number}} {{field}}', { number: i + 1, field: translate('Conversation type') })} value={r.peerKind} disabled={!canConfigure} onChange={e => setConfig({ ...config, routes: config.routes.map((x, j) => i === j ? { ...x, peerKind: e.target.value as 'DIRECT' | 'GROUP' } : x) })}><option value="DIRECT">{translate("Direct chat")}</option><option value="GROUP">{translate("Group chat")}</option></select>
        </div>
        {target(r, t => setConfig({ ...config, routes: config.routes.map((x, j) => i === j ? { ...x, ...t } : x) }), translate('Route {{number}} {{field}}', { number: i + 1, field: translate('Intake target') }))}
        {canConfigure && <div className="space-y-2 border-t pt-3"><label className="flex gap-2 text-sm"><input aria-label={translate('Route {{number}} {{field}}', { number: i + 1, field: translate('Restrict user groups') })} type="checkbox" checked={r.restrictGroups || false} onChange={e => setConfig({ ...config, routes: config.routes.map((x, j) => i === j ? { ...x, restrictGroups: e.target.checked } : x) })} />{translate("Only selected user groups can submit tasks and receive work events through this route")}</label>{r.restrictGroups && <div className="flex flex-wrap gap-3">{Object.entries(groups.data?.groups || {}).map(([id, g]) => <label key={id} className="flex gap-2 text-sm"><input aria-label={translate('Route {{number}} {{field}}', { number: i + 1, field: g.name })} type="checkbox" checked={r.allowedGroups?.includes(id) || false} onChange={e => setConfig({ ...config, routes: config.routes.map((x, j) => i === j ? { ...x, allowedGroups: e.target.checked ? [...x.allowedGroups || [], id] : x.allowedGroups?.filter(v => v !== id) } : x) })} />{g.name}</label>)}{!r.allowedGroups?.length && <span className="text-xs text-amber-700">{translate("No work requests are accepted until a user group is selected.")}</span>}</div>}</div>}
        {canConfigure && <button className={button} onClick={() => setConfig({ ...config, routes: config.routes.filter((_, j) => i !== j) })}>{translate("Remove route")}</button>}
      </div>)}
      {canConfigure && <button className={button} onClick={() => setConfig({ ...config, routes: [...config.routes, { accountId: '', peerId: '', peerKind: 'DIRECT', targetType: 'agent', targetRef: '' }] })}>{translate("Add conversation route")}</button>}
      <h3 className="font-medium">{translate("Work delivery")}</h3>
      <p className="text-sm text-slate-600">{translate("Delivery goes only to associated conversations. Binding an Agent or Team does not subscribe to all its work.")}</p>
      <div className="flex gap-4">{[['result', 'Work results'], ['status', 'Status changes']].map(([event, name]) => <label key={event} className="flex gap-2 text-sm"><input type="checkbox" checked={config.notifyEvents.includes(event)} disabled={!canConfigure} onChange={e => setConfig({ ...config, notifyEvents: e.target.checked ? [...config.notifyEvents, event] : config.notifyEvents.filter(x => x !== event) })} />{translate(name || '')}</label>)}</div>
      {canConfigure && <button className={button} disabled={busy} onClick={() => void perform(async () => { setConfig(await saveChannelWorkSettings(channelId, config)); setNotice('Work intake and delivery configuration saved.'); })}>{translate("Save work configuration")}</button>}
    </section>}
    <section className={panel}>
      <div className="flex justify-between"><h2 className="font-semibold text-lg">{translate("My work associations and delivery history")}</h2><button className={button} disabled={busy} onClick={() => void perform(refreshActivity)}>{translate("Refresh history")}</button></div>
      <p className="text-sm text-slate-600">{translate("Platform acceptance does not confirm that a user has read the message or complete work acceptance or tool approval. Approve tools in the console.")}</p>
      {activity?.links.map(l => <div className="flex gap-3 items-center text-sm" key={l.id}><Link className="text-indigo-700" to={scope.scopedPath(`/work/issues/${l.issueId}`)}>{l.issueId}</Link><span className="break-all">{l.address.peerId}{l.address.threadId ? ` / ${l.address.threadId}` : ''}</span>{l.active ? <button className={button} disabled={busy} onClick={() => void perform(() => unsubscribeChannelWork(channelId, l.id))}>{translate("Stop delivery")}</button> : <span>{translate("Stopped")}</span>}</div>)}
      {activity?.inbounds?.some(m => m.state === 'failed') && <div className="rounded border border-amber-200 p-3"><h3 className="font-medium">{translate("Incoming messages awaiting retry")}</h3>{activity.inbounds.filter(m => m.state === 'failed').map(m => <div className="flex gap-3 items-center text-sm" key={m.id}><code>{m.id}</code><span>{m.attempts} {translate("failed attempts")}</span><button className={button} disabled={busy || !canUse} onClick={() => void perform(() => retryChannelIntake(channelId, m.id))}>{translate("Process again")}</button></div>)}</div>}
      <div className="overflow-auto"><table className="w-full text-sm text-left"><thead><tr><th>{translate("Status")}</th><th>{translate("Attempts")}</th><th>{translate("Platform message ID")}</th><th>{translate("Actions")}</th></tr></thead><tbody>
        {activity?.deliveries.map(d => <tr className="border-t" key={d.id}><td className="py-3">{translate(states[d.state] || d.state)}{d.lastError && <p className="text-xs text-red-700">{d.lastError}</p>}</td><td>{d.attempts}</td><td className="font-mono break-all">{d.providerMessageId || '—'}</td><td>{d.state === 'failed' && <button className={button} disabled={busy} onClick={() => void perform(() => retryChannelDelivery(channelId, d.id))}>{translate("Retry")}</button>}</td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}
