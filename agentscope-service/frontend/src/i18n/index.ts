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

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { localeStorageKey, readInitialLocale, type Locale } from './locale';

async function loadLocale(locale: Locale) {
  if (locale === 'zh-CN' && !i18n.hasResourceBundle(locale, 'translation')) {
    const { zhCN } = await import('./zh-CN');
    i18n.addResourceBundle(locale, 'translation', zhCN);
  }
}

async function initializeLocalization() {
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: {} } },
    lng: 'en',
    supportedLngs: ['en', 'zh-CN'],
    fallbackLng: 'en',
    keySeparator: false,
    nsSeparator: false,
    returnEmptyString: true,
    interpolation: { escapeValue: false },
  });
  let locale = readInitialLocale();
  try {
    await loadLocale(locale);
  } catch {
    locale = 'en';
  }
  await i18n.changeLanguage(locale);
  document.documentElement.lang = locale;
}

export const localizationReady = initializeLocalization();
let latestRequest = 0;

export async function setLocale(locale: Locale): Promise<void> {
  const request = ++latestRequest;
  await localizationReady;
  await loadLocale(locale);
  if (request !== latestRequest) return;
  await i18n.changeLanguage(locale);
  document.documentElement.lang = locale;
  try {
    localStorage.setItem(localeStorageKey, locale);
  } catch {
    // Keep the language for this visit when storage is unavailable.
  }
}

export default i18n;
