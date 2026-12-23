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
import { LanguageSelect } from '@/i18n/LanguageSelect';
import { useAccountIdentity } from '@/lib/accountIdentity';
import { logoutAccount } from '@/api/auth';
/*
 * Copyright 2024-2026 the original author or authors.
 * Licensed under the Apache License, Version 2.0.
 */

import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { resourceURL } from '@/api/resourceAccess';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
  BriefcaseBusiness,
  CircleGauge,
  ClipboardCheck,
  Database,
  FileStack,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Search,
  Settings2,
  ShieldCheck,
  UsersRound,
  UserRound,
} from 'lucide-react';
import { namespaceCan } from '@/lib/namespaceScope';
import { cn } from '@/lib/utils';
import { clearToken, getRoles, getUsername, isAdmin } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { useControlPlaneScope } from './ScopeContext';
import { NamespaceSwitcher } from './NamespaceSwitcher';
import { CommandPalette, useCommandPaletteShortcut } from './CommandPalette';
import { useCollaborationEvents } from './useCollaborationEvents';
import { getInboxSummary } from '@/api/collaboration';
import { formatAttentionCount, type ApprovalAttentionSummary } from './approvalAttention';

type NavItem = {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
  admin?: boolean;
  operator?: boolean;
  agentCenter?: boolean;
  configure?: boolean;
};

type NavGroup = { label?: string; items: NavItem[] };

const navigation: NavGroup[] = [
  { items: [{ to: '/work/overview', label: 'Overview', icon: CircleGauge, end: true }] },
  {
    label: 'Work',
    items: [
      { to: '/work/chat', label: 'Chat', icon: MessageSquare },
      { to: '/work/issues', label: 'Issues', icon: FileStack },
      { to: '/work/inbox', label: 'Inbox', icon: ClipboardCheck },
      { to: '/work/automations', label: 'Automations', icon: BriefcaseBusiness },
    ],
  },
  {
    label: 'Design',
    items: [
      { to: '/agent-center/agents', label: 'Agents', icon: Bot, agentCenter: true },
      { to: '/agent-center/teams', label: 'Teams', icon: UsersRound, agentCenter: true },
      { to: '/agent-center/workflows', label: 'Workflows', icon: Network, agentCenter: true },
      { to: '/agent-center/entrypoints', label: 'Channels', icon: Network, agentCenter: true, configure: true },
    ],
  },
  {
    label: 'Resources',
    items: [
      { to: '/agent-center/workspaces', configure: true, label: 'Workspaces', icon: FileStack, agentCenter: true },
      { to: '/agent-center/environments', configure: true, label: 'Environments', icon: Settings2, agentCenter: true },
      { to: '/agent-center/memory', configure: true, label: 'Memory', icon: Database, agentCenter: true },
      { to: '/agent-center/vaults', configure: true, label: 'Vault', icon: ShieldCheck, agentCenter: true },
    ],
  },
];

const routeLabels: Array<[string, string]> = [
  ['/work/overview', 'Overview'],
  ['/work/chat', 'Chat'],
  ['/work/issues', 'Issues'],
  ['/work/inbox', 'Inbox'],
  ['/work/automations', 'Automations'],
  ['/work/activity', 'Activity'],
  ['/work/executions', 'Executions'],
  ['/work/sessions', 'Sessions'],
  ['/agent-center/agents', 'Agents'],
  ['/agent-center/teams', 'Teams'],
  ['/agent-center/workflows', 'Workflows'],
  ['/agent-center/entrypoints', 'Channels'],
  ['/agent-center/workspaces', 'Workspaces'],
  ['/agent-center/environments', 'Environments'],
  ['/agent-center/memory', 'Memory'],
  ['/agent-center/vaults', 'Vault'],
  ['/managed/profile', 'Profile'],
  ['/managed/admin/users', 'Users'],
  ['/settings/namespaces', 'Namespaces'],
  ['/settings/users', 'Users'],
  ['/settings/access-log', 'Access log'],
  ['/settings/profile', 'Profile'],
];

function matches(pathname: string, to: string, end?: boolean): boolean {
  if (end) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

function SidebarLink({ item, attention }: { item: NavItem; attention?: ApprovalAttentionSummary }) {
  const { t } = useTranslation();
  const { scopedPath } = useControlPlaneScope();
  const location = useLocation();
  const Icon = item.icon;
  const active = matches(location.pathname, item.to, item.end);
  return (
    <NavLink
	  to={scopedPath(item.to)}
      className={cn(
        'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        active
          ? 'bg-accent text-accent-foreground'
          : 'text-slate-600 hover:bg-muted hover:text-foreground',
      )}
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-slate-500 group-hover:text-current" />
      <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
      {!!attention?.total && (
        <span
          className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-amber-800"
          aria-label={t('{{count}} items need attention', { count: attention.total })}
          title={[t('{{count}} pending confirmation', { count: attention.pending, defaultValue_one: '{{count}} pending confirmation', defaultValue_other: '{{count}} pending confirmations' }), t('{{count}} unread notification', { count: attention.unread, defaultValue_one: '{{count}} unread notification', defaultValue_other: '{{count}} unread notifications' })].join(' · ')}
        >
          {formatAttentionCount(attention.total)}
        </span>
      )}
    </NavLink>
  );
}

export default function AppShell() {
  const { t } = useTranslation();
  useAccountIdentity();
  const location = useLocation();
  const navigate = useNavigate();
  const username = getUsername();
  const admin = isAdmin();
  const roles = getRoles().map((role) => role.toLowerCase());
  const scope = useControlPlaneScope();
	useCollaborationEvents(scope.tenant, scope.namespace);
  const inboxSummary = useQuery({
    queryKey: ['inbox-summary', scope.tenant, scope.namespace],
    queryFn: () => getInboxSummary(scope.tenant, scope.namespace),
    refetchInterval: 5_000,
  });
  const summary = inboxSummary.data?.summary;
  const approvalAttention = summary ? { total: summary.attentionTotal, unread: summary.unread, pending: summary.pendingApprovals } : undefined;
  const canAgentCenter = scope.roles.length > 0 || admin || roles.includes('agent_developer') || roles.includes('operator');
  const visibleNavigation = navigation.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      (!item.configure || namespaceCan(scope.roles, 'configure')) && (!item.admin || admin) && (!item.operator || admin || roles.includes('operator')) && (!item.agentCenter || canAgentCenter)),
  })).filter((group) => group.items.length > 0);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const openCommand = useCallback(() => setCommandOpen(true), []);
  useCommandPaletteShortcut(openCommand);
  useEffect(() => setMobileNavOpen(false), [location.pathname]);
  const resourceMatch = location.pathname.match(/^\/agent-center\/(agents|teams|workflows|entrypoints|workspaces)\/([^/]+)/);
  const accessLink = resourceMatch && resourceMatch[2] !== 'new' && !location.pathname.includes('/manage') ? resourceURL(scope.namespace, ({ agents: 'agent', teams: 'team', workflows: 'workflow', entrypoints: 'channel', workspaces: 'workspace' } as Record<string, string>)[resourceMatch[1]], decodeURIComponent(resourceMatch[2])) : undefined;
  const context = routeLabels.find(([prefix]) => matches(location.pathname, prefix));

  return (
    <div className="flex h-full min-h-0 bg-canvas">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-50 -translate-y-20 rounded-md bg-primary px-3 py-2 text-sm text-white focus:translate-y-0"
      >
        {t('Skip to content')}
      </a>
      {mobileNavOpen && <button type="button" aria-label={t('Close navigation')} className="fixed inset-0 z-30 bg-slate-950/35 lg:hidden" onClick={() => setMobileNavOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-border bg-white transition-transform lg:static lg:z-auto lg:translate-x-0', mobileNavOpen ? 'translate-x-0' : '-translate-x-full')}>
        <div className="border-b border-border px-4 py-4">
          <Link className="flex items-center gap-3 rounded-lg" to="/work/overview">
            <img src="/logo.svg" alt="AgentScope" className="h-9 w-9 shrink-0" width={36} height={36} />
            <div className="min-w-0">
              <div className="text-lg font-bold tracking-tight text-foreground">AgentScope Service</div>
              <div className="truncate text-xs text-muted-foreground">{t('Control plane')}</div>
            </div>
          </Link>
        </div>

        <NamespaceSwitcher />

        <nav aria-label={t('Primary navigation')} className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {visibleNavigation.map((group, index) => <div key={group.label || `primary-${index}`} className="space-y-1">
            {group.label && <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{t(group.label)}</div>}
            {group.items.map((item) => <SidebarLink key={item.to} item={item} attention={item.to === '/work/inbox' ? approvalAttention : undefined} />)}
          </div>)}
        </nav>

        <div className="border-t border-border bg-slate-50/60 p-3">
          <div className="mb-2 truncate px-2 text-xs text-muted-foreground">{t('Signed in as {{username}}', { username: username || t('guest') })}</div>
          <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-1">
            <Button variant="ghost" size="sm" className="h-8 min-w-0 gap-1.5 px-2 text-xs text-slate-600" onClick={() => navigate('/settings/namespaces')}><Settings2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t('Access settings')}</span></Button>
            <Button variant="ghost" size="sm" className="h-8 min-w-0 gap-1.5 px-2 text-xs text-slate-600" onClick={() => navigate('/settings/profile')}><UserRound className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t('Profile')}</span></Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-slate-500"
              aria-label={t('Sign out')}
              title={t('Sign out')}
              onClick={async () => { try { await logoutAccount(); } finally { clearToken(); navigate('/login'); } }}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-white px-3 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('Open navigation')} onClick={() => setMobileNavOpen(true)}><Menu className="h-4 w-4" /></Button>
            <div className="hidden min-w-0 text-sm font-medium text-foreground xl:block">{context ? t(context[1]) : 'AgentScope'}</div>
          </div>
          <div className="flex items-center gap-3">
            <LanguageSelect />
            {accessLink && <Link className="text-xs font-medium text-indigo-600" to={accessLink}>{t('Access & dependencies')}</Link>}
            <button type="button" onClick={openCommand} className="flex h-8 items-center gap-2 rounded-lg border border-border bg-muted px-2 text-xs text-muted-foreground hover:bg-slate-100 sm:min-w-52 sm:px-3" aria-label={t('Search')}><Search className="h-3.5 w-3.5" /><span className="hidden flex-1 text-left sm:block">{t('Search')}</span><kbd className="hidden rounded border bg-white px-1.5 py-0.5 font-mono text-[10px] sm:block">⌘K</kbd></button>
            {scope.selectorVisible && <div className="hidden font-mono text-xs text-muted-foreground md:block">{scope.tenant} / {scope.namespace}</div>}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 overflow-auto bg-white focus:outline-none">
          <Outlet />
        </main>
      </div>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}
