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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { legacyLocaleStorageKey, localeStorageKey } from './locale';

function browser(saved: Record<string, string> = {}, languages = ['en-US']) {
  const values = new Map(Object.entries(saved));
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('navigator', { languages, language: languages[0] });
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('./zh-CN');
  vi.resetModules();
});

describe('console language initialization and switching', () => {
  it('recognizes the earlier saved preference and persists the next choice', async () => {
    const storage = browser({ [legacyLocaleStorageKey]: 'zh-CN' });
    const { default: i18n, localizationReady, setLocale } = await import('./index');
    await localizationReady;
    expect(i18n.t('Sign in')).toBe('登录');
    expect(document.documentElement.lang).toBe('zh-CN');
    await setLocale('en');
    expect(i18n.t('Sign in')).toBe('Sign in');
    expect(storage.getItem(localeStorageKey)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('gives the current preference priority over the legacy preference', async () => {
    browser({ [localeStorageKey]: 'en', [legacyLocaleStorageKey]: 'zh-CN' }, ['zh-CN']);
    const { default: i18n, localizationReady } = await import('./index');
    await localizationReady;
    expect(i18n.language).toBe('en');
    expect(i18n.hasResourceBundle('zh-CN', 'translation')).toBe(false);
  });

  it('supports blocked browser storage and honors the latest switch request', async () => {
    const storage = browser({}, ['fr-FR', 'zh-Hans-CN']);
    storage.getItem.mockImplementation(() => { throw new Error('blocked'); });
    storage.setItem.mockImplementation(() => { throw new Error('blocked'); });
    const { default: i18n, localizationReady, setLocale } = await import('./index');
    await localizationReady;
    expect(i18n.language).toBe('zh-CN');
    await Promise.all([setLocale('zh-CN'), setLocale('en')]);
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('falls back on initial catalog failure and preserves the language on failed switching', async () => {
    browser({ [localeStorageKey]: 'zh-CN' });
    vi.doMock('./zh-CN', () => { throw new Error('catalog unavailable'); });
    const { default: i18n, localizationReady, setLocale } = await import('./index');
    await localizationReady;
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    await expect(setLocale('zh-CN')).rejects.toThrow();
    expect(i18n.language).toBe('en');
    expect(localStorage.getItem(localeStorageKey)).toBe('zh-CN');
  });
});
