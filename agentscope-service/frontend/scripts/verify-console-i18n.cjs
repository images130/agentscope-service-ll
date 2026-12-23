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

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');

// All HTTP and WebSocket requests are intercepted. No HTTP server is started.
const assets = path.resolve(__dirname, '../../service-controlplane/ui');
const output = process.env.CONSOLE_SCREENSHOT_DIR || path.join(os.tmpdir(), 'agentscope-console-ui');
const origin = 'http://agentscope.test';
const roles = ['admin', 'developer', 'member', 'operator'];
const account = { userId: 'preview-user', username: 'admin', displayName: 'Profile', roles, isAdmin: true };
const namespace = { tenant: 'default', name: 'default', displayName: 'Default', kind: 'shared', roles, owner: account.userId, archived: false, version: 1, memberCount: 1, canManage: true };
const token = 'preview.' + Buffer.from(JSON.stringify({ username: 'admin', sub: account.userId, roles })).toString('base64url') + '.preview';

function fixture(url) {
  if (url === '/api/auth/me' || url === '/api/user/profile') return account;
  if (url === '/api/v1/me/scope') return { tenant: 'default', namespace: 'default', mode: 'multi', selectorVisible: true, namespaces: [namespace] };
  if (url === '/api/v1/inbox/summary') return { summary: { unread: 0, attentionTotal: 0, pendingApprovals: 0 } };
  if (url === '/api/v1/me/preferences') return { preferences: {} };
  if (url === '/api/user/channel-connections') return { identities: [], subscriptions: [] };
  if (['/api/admin/users', '/api/workspaces', '/api/environments', '/api/memory-stores', '/api/vaults', '/api/channels'].includes(url)) return [];
  if (url === '/api/v1/me/namespaces' || url === '/api/v1/namespaces') return { items: [namespace] };
  return { items: [], profiles: [], pools: [], hosts: [], total: 0 };
}

async function contextFor(browser, authenticated) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  await context.addInitScript(({ token, authenticated }) => {
    if (authenticated) localStorage.setItem('claw_token', token);
    if (!localStorage.getItem('agentscope.console.locale')) localStorage.setItem('agentscope.console.locale', 'zh-CN');
  }, { token, authenticated });
  await context.routeWebSocket('**/*', () => {});
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/auth/login') return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname.endsWith('/events/stream')) return route.fulfill({ contentType: 'text/event-stream', body: '' });
      return route.fulfill({ json: fixture(url.pathname) });
    }
    const resource = url.pathname.startsWith('/assets/') || url.pathname === '/logo.svg' ? url.pathname : '/index.html';
    const file = path.resolve(assets, '.' + resource);
    if (!file.startsWith(assets + path.sep)) return route.abort();
    const types = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' };
    return route.fulfill({ path: file, contentType: types[path.extname(file)] || 'application/octet-stream' });
  });
  return context;
}

async function switchLanguage(page, language) {
  await page.getByRole('button', { name: /^(语言|Language)$/ }).click();
  await page.getByRole('menuitemradio', { name: language === 'en' ? 'English' : '简体中文', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', language);
}

async function main() {
  if (!fs.existsSync(path.join(assets, 'index.html'))) throw new Error('Run npm run build before the offline checks.');
  fs.mkdirSync(output, { recursive: true });
  const channel = process.env.CONSOLE_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined);
  const browser = await chromium.launch({ channel, headless: true });
  try {
    const context = await contextFor(browser, true);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const pages = [
      ['/work/chat', '对话', /New chat|Start a new chat|No active chats|Choose an Agent/],
      ['/settings/profile', '个人资料', /My Namespaces|Security|Connections/],
      ['/settings/users', '用户', /Create user|No matching accounts/],
      ['/agent-center/agents', '智能体', /New agent|Managed|Hosted|Disabled/],
      ['/agent-center/agents/new', '创建智能体', /AgentScope Managed|Instructions: native/],
      ['/work/overview', '概览', /Open issues|Needs attention/],
      ['/work/issues', '事项', /Create the first durable|个事项s|In review/],
      ['/settings/namespaces', '命名空间', /Manage namespace|Open space/],
    ];
    for (const [route, title, untranslated] of pages) {
      await page.goto(origin + route);
      await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
      // Await data-backed empty states so loading UI cannot mask untranslated copy.
      if (route === '/work/chat') await expect(page.getByRole('heading', { name: '没有支持对话的智能体' })).toBeVisible();
      if (route === '/agent-center/agents') await expect(page.getByText('还没有智能体', { exact: true })).toBeVisible();
      if (route === '/work/issues') await expect(page.getByText('在此命名空间创建第一个事项，持续跟进工作进展。', { exact: true })).toBeVisible();
      expect(await page.locator('main').innerText(), route).not.toMatch(untranslated);
      if (route === '/work/chat') {
        const language = page.getByRole('button', { name: '语言', exact: true });
        const metrics = await language.evaluate(node => ({ size: getComputedStyle(node).fontSize, height: node.getBoundingClientRect().height }));
        expect(metrics).toEqual({ size: '12px', height: 32 });
        for (const name of ['访问设置', '个人资料']) {
          const button = page.getByRole('button', { name, exact: true });
          expect(await button.locator('span').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        }
        await page.screenshot({ path: path.join(output, 'agentscope-chat-zh.png'), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: path.join(output, 'agentscope-chat-mobile.png'), fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
      console.log('PASS ' + route);
    }

    await page.goto(origin + '/settings/profile');
    const displayName = page.getByLabel('显示名称', { exact: true });
    await expect(displayName).toHaveValue('Profile');
    await displayName.fill('Research notes');
    await switchLanguage(page, 'en');
    await expect(page.getByLabel('Display name', { exact: true })).toHaveValue('Research notes');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await switchLanguage(page, 'zh-CN');

    await page.goto(origin + '/agent-center/agents/new');
    await page.getByLabel('名称', { exact: true }).fill('Profile');
    await switchLanguage(page, 'en');
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Profile');
    await expect(page.getByLabel('Runtime', { exact: true })).toHaveValue('managed');
    expect(errors).toEqual([]);
    await context.close();

    const anonymous = await contextFor(browser, false);
    const login = await anonymous.newPage();
    login.on('pageerror', error => errors.push(error.message));
    await login.goto(origin + '/login');
    await login.getByLabel('用户名', { exact: true }).fill('Profile');
    await login.getByLabel('密码', { exact: true }).fill('incorrect-password');
    await login.getByRole('button', { name: '登录', exact: true }).click();
    await expect(login.getByRole('alert')).toHaveText('用户名或密码错误');
    await switchLanguage(login, 'en');
    await expect(login.getByLabel('Username', { exact: true })).toHaveValue('Profile');
    await expect(login.getByRole('alert')).toHaveText('Invalid username or password');
    await login.reload();
    await expect(login.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
    await anonymous.close();
    console.log('PASS language persistence, drafts, resource identifiers, login errors and responsive layout');
    console.log('Screenshots: ' + output);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
