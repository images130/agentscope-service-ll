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

import { describe, expect, it } from 'vitest';
import { createInstance } from 'i18next';
import { resolveLocale } from './locale';
import { zhCN } from './zh-CN';

describe('console locale rules and catalog', () => {
  it('prefers a valid saved locale, then the first supported browser language', () => {
    expect(resolveLocale('en', ['zh-CN'])).toBe('en');
    expect(resolveLocale('zh-CN', ['en-US'])).toBe('zh-CN');
    expect(resolveLocale('invalid', ['fr-FR', 'zh-Hans-CN', 'en-US'])).toBe('zh-CN');
    expect(resolveLocale(null, ['fr-FR', 'en-GB', 'zh-CN'])).toBe('en');
    expect(resolveLocale(null, ['fr-FR'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
  });

  it('translates copy without recursively translating dynamic values', async () => {
    const instance = createInstance();
    await instance.init({
      resources: { en: { translation: {} }, 'zh-CN': { translation: zhCN } },
      lng: 'zh-CN', fallbackLng: 'en', keySeparator: false, nsSeparator: false, returnEmptyString: true,
      interpolation: { escapeValue: false },
    });
    expect(instance.t('Sign in')).toBe('登录');
    expect(instance.t('s')).toBe('');
    expect(instance.t('Create the first durable work item in this scope.')).toBe('在此命名空间创建第一个事项，持续跟进工作进展。');
    expect(instance.t('Signed in as {{username}}', { username: 'Profile' })).toContain('Profile');
    expect(instance.t('Signed in as {{username}}', { username: '{{other}}', other: 'alice' })).toContain('{{other}}');
    expect(instance.t('{{count}} pending confirmation', { count: 2 })).toBe('2 项待确认');
    await instance.changeLanguage('en');
    expect(instance.t('Sign in')).toBe('Sign in');
    expect(instance.t('Untranslated business page')).toBe('Untranslated business page');
    expect(instance.t('{{count}} unread notification', { count: 2, defaultValue_one: '{{count}} unread notification', defaultValue_other: '{{count}} unread notifications' })).toBe('2 unread notifications');
  });

  it('retains all named interpolation placeholders', () => {
    const placeholders = (message: string) => (message.match(/\{\{[^{}]+\}\}/g) ?? []).sort();
    for (const [key, translated] of Object.entries(zhCN)) {
      const source = key.replace(/_(one|other)$/, '');
      expect(placeholders(translated), key).toEqual(placeholders(source));
    }
  });
});
