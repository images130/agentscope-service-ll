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

import { useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useTranslation } from 'react-i18next';
import { setLocale } from './index';
import { isLocale, locales } from './locale';

export function LanguageSelect() {
  const { t, i18n } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative shrink-0">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label={t('Language')} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Languages className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{i18n.language === 'zh-CN' ? '中文' : 'EN'}</span>
            <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={8} collisionPadding={12} className="z-[100] min-w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-md">
            <DropdownMenu.RadioGroup value={i18n.language} onValueChange={locale => {
              if (!isLocale(locale)) return;
              setFailed(false);
              void setLocale(locale).catch(() => setFailed(true));
            }}>
              {Object.entries(locales).map(([locale, name]) => (
                <DropdownMenu.RadioItem key={locale} value={locale} lang={locale} className="flex cursor-pointer items-center justify-between gap-5 rounded-lg px-3 py-2 text-sm text-slate-600 outline-none data-[highlighted]:bg-slate-50 data-[state=checked]:text-indigo-600">
                  {name}
                  <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" /></DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {failed && <span role="alert" className="absolute right-0 top-10 z-50 w-52 rounded-lg border border-red-100 bg-white p-2 text-xs text-red-600 shadow-sm">{t('Could not load language. Please try again.')}</span>}
    </div>
  );
}
