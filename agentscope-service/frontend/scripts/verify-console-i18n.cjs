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
const origin = 'https://agentscope.test';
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
  return { items: [], bindings: [], profiles: [], pools: [], hosts: [], total: 0 };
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
      expect(await page.locator('body').innerText(), route).not.toMatch(untranslated);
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

    // Verify the real Chat error state without opening a server port.
    const failedChat = { id: 'failed-chat', tenant: 'default', namespace: 'default', agentId: 'agent', agentName: '本地模型',
      sessionId: 'failed-session', title: '上下文错误回归', status: 'active', pinned: false, version: 1,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await context.route('**/api/v1/chats?*', route => route.fulfill({ json: { items: [failedChat] } }));
    await context.route('**/api/v1/sessions/failed-session/events?*', route => route.fulfill({ json: { events: [
      { id: 1, seq: 1, eventType: 'user.message', role: 'user', content: '你好' },
      { id: 2, seq: 2, eventType: 'session.error', role: 'system', content: 'the prompt is longer than the context length currently available to the model' },
      { id: 3, seq: 3, eventType: 'session.status_terminated', role: 'system' },
    ] } }));
    await page.goto(origin + '/work/chat?chat=failed-chat');
    await expect(page.getByRole('alert')).toContainText('模型上下文容量不足');
    await expect(page.getByRole('textbox')).toBeEnabled();
    await expect(page.getByRole('alert')).toContainText('OLLAMA_CONTEXT_LENGTH');
    await page.screenshot({ path: path.join(output, 'agentscope-chat-context-error.png'), fullPage: true });
    console.log('PASS Chat runtime error alert and composer recovery');
    await context.route('**/api/v1/sessions/failed-session/events?*', route => route.fulfill({ json: { events: [
      { seq: 1, eventType: 'agent.thread_context_compacted', role: 'assistant' },
      { seq: 2, eventType: 'user.message', role: 'user', content: 'You are in the middle of a conversation that has been summarized.', frameworkMeta: { message_id: 'item___compaction_summary__:fixture' } },
      { seq: 3, eventType: 'user.message', role: 'user', content: '你好' },
      { seq: 4, eventType: 'event_delta', frameworkMeta: { public_event: { type: 'item.delta', payload: { item_id: 'assistant-item', content: [{ type: 'text', text: '你好' }] } } } },
      { seq: 5, eventType: 'agent.message', role: 'assistant', content: '你好，模型已正常回复。', frameworkMeta: { message_id: 'assistant-item' } },
      { seq: 6, eventType: 'session.status_idle', role: 'system' },
    ] } }));
    await page.reload();
    await expect(page.getByText('你好，模型已正常回复。', { exact: true })).toBeVisible();
    await expect(page.locator('[data-message-id]')).toHaveCount(2);
    await expect(page.getByText('You are in the middle of a conversation that has been summarized.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox')).toBeEnabled();
    await page.screenshot({ path: path.join(output, 'agentscope-chat-summary-fixed.png'), fullPage: true });
    console.log('PASS Chat hides internal summaries and merges native streamed replies');

    // Delta-heavy history must hydrate readable turns without requiring a click.
    const history = [];
    for (let turn = 0; turn < 35; turn += 1) {
      history.push({ seq: history.length + 1, eventType: 'user.message', role: 'user', content: `历史问题 ${turn}` });
      for (let n = 0; n < 150; n += 1) history.push({ seq: history.length + 1, eventType: 'event_delta' });
      history.push({ seq: history.length + 1, eventType: 'agent.message', role: 'assistant', content: `历史回答 ${turn}。这是一段用于验证滚动位置的回答。` });
      history.push({ seq: history.length + 1, eventType: 'session.status_idle', role: 'system' });
    }
    let olderReads = 0;
    await context.route('**/api/v1/sessions/failed-session/events?*', async route => {
      const params = new URL(route.request().url()).searchParams;
      const before = params.get('before');
      if (before) olderReads += 1;
      const after = params.get('after');
      const rows = history.filter(item => (!before || item.seq < Number(before)) && (!after || item.seq > Number(after)));
      await route.fulfill({ json: { events: after ? rows.slice(0, Number(params.get('limit'))) : rows.slice(-Number(params.get('limit'))) } });
    });
    await page.reload();
    await expect.poll(() => page.locator('[data-message-id]').count()).toBeGreaterThanOrEqual(20);
    await expect(page.getByText('历史回答 34。这是一段用于验证滚动位置的回答。', { exact: true })).toBeVisible();
    const scroll = page.locator('[data-conversation-scroll]');
    const anchor = await scroll.evaluate(node => {
      node.scrollTop = 50;
      const row = Array.from(node.querySelectorAll('[data-message-id]')).find(row => row.getBoundingClientRect().bottom > node.getBoundingClientRect().top + 50);
      return { id: row.dataset.messageId, top: row.getBoundingClientRect().top };
    });
    await expect.poll(() => page.locator('[data-message-id]').count()).toBeGreaterThan(25);
    const anchoredTop = await page.locator('[data-message-id]').evaluateAll((rows, id) => rows.find(row => row.dataset.messageId === id).getBoundingClientRect().top, anchor.id);
    expect(Math.abs(anchoredTop - anchor.top)).toBeLessThan(5);
    await expect(page.getByRole('button', { name: '回到最新', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '回到最新', exact: true }).click();
    await expect(page.getByText('历史回答 34。这是一段用于验证滚动位置的回答。', { exact: true })).toBeVisible();
    expect(olderReads).toBeGreaterThan(0);
    const listBox = await page.locator('[data-chat-list]').boundingBox();
    const workspaceBox = await page.locator('[data-chat-workspace]').boundingBox();
    expect(Math.abs(listBox.y - workspaceBox.y)).toBeLessThan(2);
    expect(Math.abs(listBox.height - workspaceBox.height)).toBeLessThan(2);
    expect(workspaceBox.y + workspaceBox.height).toBeLessThanOrEqual(1000);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    await page.screenshot({ path: path.join(output, 'agentscope-chat-history-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect.poll(() => page.locator('aside').first().evaluate(node => node.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: path.join(output, 'agentscope-chat-history-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log('PASS message-aware hydration, automatic older history, scroll anchor and jump to latest');



    let fileUploads = 0;
    let attachmentSends = 0;
    let attachmentKey;
    await context.route('**/api/v1/chats/failed-chat/files*', async route => {
      fileUploads += 1;
      const headers = route.request().headers();
      expect(headers['idempotency-key']).toBeTruthy();
      return route.fulfill({ status: 201, json: { file_id: `file-${fileUploads}`, name: decodeURIComponent(headers['x-file-name']), media_type: headers['content-type'] } });
    });
    await context.route('**/api/v1/chats/failed-chat/turns*', async route => {
      attachmentSends += 1;
      const request = route.request();
      expect(request.postDataJSON().fileIds).toHaveLength(2);
      if (attachmentSends === 1) {
        attachmentKey = request.headers()['idempotency-key'];
        return route.fulfill({ status: 422, json: { error: JSON.stringify({ detail: 'No readable text found. Scanned documents require OCR; upload page images to a vision model.' }) } });
      }
      expect(request.headers()['idempotency-key']).toBe(attachmentKey);
      history.push({ seq: history.length + 1, eventType: 'user.message', role: 'user', content: 'Review attachments', frameworkMeta: { message_id: 'attachment-message', public_event: { type: 'item.completed', payload: { item: { content: [
        { type: 'text', text: 'Review attachments' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=' } },
        { type: 'text', text: '\n[Attached document: source.txt]\nSource fact 42\n[End attached document]\n' },
      ] } } } } });
      return route.fulfill({ status: 202, json: { status: 'running' } });
    });
    await page.locator('input[type=file]').setInputFiles({ name: 'source.txt', mimeType: 'text/plain', buffer: Buffer.from('Source fact 42') });
    await page.getByRole('textbox').evaluate(node => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII='), character => character.charCodeAt(0))], 'pasted.png', { type: 'image/png' }));
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    await expect(page.getByText('source.txt', { exact: true })).toBeVisible();
    await expect(page.getByText('pasted.png', { exact: true })).toBeVisible();
    await expect.poll(() => page.locator('aside').first().evaluate(node => node.getBoundingClientRect().left)).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: path.join(output, 'agentscope-chat-attachments.png'), fullPage: true });
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('未提取到可读文字');
    await expect(page.getByText('source.txt', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(page.getByAltText('已附图片', { exact: true })).toBeVisible();
    await expect(page.locator('summary').filter({ hasText: 'source.txt' })).toBeVisible();
    // The durable user echo arrives while the model remains busy, before a terminal event.
    await expect(page.getByText('Review attachments', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('textbox')).toBeDisabled();
    history.push({ seq: history.length + 1, eventType: 'session.status_idle', role: 'system' });
    expect(fileUploads).toBe(2);
    expect(attachmentSends).toBe(2);
    console.log('PASS file selection, clipboard image, readable errors, retry keys and attachment history');

    await context.route('**/api/v1/agents/i18n-agent**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      const agent = { id: 'i18n-agent', agentKey: 'i18n-agent', displayName: 'Local model', tenant: 'default', namespace: 'default', status: 'active', version: 1 };
      const definition = { id: agent.id, name: agent.displayName, model: 'ollama:qwen4:35b-a3b', system: 'Keep my instructions', tools: [], skills: [], mcpServers: [], tierForCurrentUser: 'EDIT' };
      if (pathname.endsWith('/overview')) return route.fulfill({ json: { readiness: { state: 'ready' }, bindings: { total: 1, enabled: 1 }, instances: { total: 0, healthy: 0 }, sessions: { active: 0, history: 0 }, usage: { totalTokens: 0 }, entrypoints: { total: 0 }, telemetry: {} } });
      const body = pathname.endsWith('/definition') ? { definition } : pathname.endsWith('/bindings') ? { items: [{ id: 'local', kind: 'managed', enabled: true }] } : pathname.endsWith('/i18n-agent') ? { agent } : { items: [], versions: [], bindings: [] };
      return route.fulfill({ json: body });
    });
    await page.goto(origin + '/agent-center/agents/i18n-agent/definition/behavior');
    for (const name of ['Overview', 'Activity', 'Definition', 'Runtime configuration', 'Connections', 'Settings', 'Behavior', 'Workspace', 'Skills', 'Tools & MCP', 'Subagents', 'Versions']) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByText('Local model', { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: path.join(output, 'agentscope-agent-definition-zh.png'), fullPage: true });
    await switchLanguage(page, 'en');
    await expect(page.getByRole('link', { name: 'Behavior', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Runtime configuration', exact: true })).toBeVisible();
    await switchLanguage(page, 'zh-CN');
    console.log('PASS populated Agent detail navigation translates in both languages');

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
