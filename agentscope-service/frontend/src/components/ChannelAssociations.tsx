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
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listChannels } from '@/api/channels';
import { useControlPlaneScope } from '@/app/ScopeContext';

export default function ChannelAssociations({ targetType, targetRef }: { targetType: 'agent' | 'team'; targetRef: string }) {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const channels = useQuery({ queryKey: ['channel-associations', scope.tenant, scope.namespace], queryFn: listChannels });
  const matches = channels.data?.filter(c => c.workTargets?.some(t => t.targetType === targetType && t.targetRef === targetRef)) || [];
  return <section className="rounded-xl border bg-white p-4 space-y-2">
    <h2 className="font-medium">{translate("Channel work intake")}</h2>
    <p className="text-sm text-muted-foreground">{translate("Work arrives through these connections; delivery scope follows each work association.")}</p>
    {channels.isError && <p className="text-sm text-red-700">{translate("Unable to load channel associations.")}</p>}
    {matches.map(c => <Link className="block text-sm text-primary" key={c.channelId} to={scope.scopedPath(`/agent-center/entrypoints/${encodeURIComponent(c.channelId)}`)}>{c.channelId} · {c.workEnabled ? translate('Enabled') : translate('Disabled')}</Link>)}
    {!channels.isLoading && !channels.isError && matches.length === 0 && <p className="text-sm text-muted-foreground">{translate("No work intake connections configured.")}</p>}
  </section>;
}
