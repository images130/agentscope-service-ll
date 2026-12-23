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

export const locales = { en: 'English', 'zh-CN': '简体中文' } as const;
export type Locale = keyof typeof locales;
export const localeStorageKey = 'agentscope.console.locale';
export const legacyLocaleStorageKey = 'agentscope.language';

export function isLocale(value: string | null): value is Locale {
  return value === 'en' || value === 'zh-CN';
}

export function resolveLocale(saved: string | null, preferred: readonly string[]): Locale {
  if (isLocale(saved)) return saved;
  for (const tag of preferred) {
    const language = tag.toLowerCase().split('-')[0];
    if (language === 'en') return 'en';
    if (language === 'zh') return 'zh-CN';
  }
  return 'en';
}

export function readInitialLocale(): Locale {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(localeStorageKey);
    if (!isLocale(saved)) saved = localStorage.getItem(legacyLocaleStorageKey);
  } catch {
    // Use browser preferences when storage is unavailable.
  }
  return resolveLocale(saved, navigator.languages?.length ? navigator.languages : [navigator.language]);
}
