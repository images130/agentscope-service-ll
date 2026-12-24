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

/*
 * Copyright 2024-2026 the original author or authors.
 * Licensed under the Apache License, Version 2.0.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, X } from 'lucide-react';
import type { ChatAttachment } from '@/api/chats';


function AttachmentTile({ item, onRemove, disabled }: { item: ChatAttachment; onRemove: () => void; disabled?: boolean }) {
  const { t: translate } = useTranslation();
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!item.file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(item.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [item.file]);
  return <div className="flex max-w-full items-center gap-2 rounded-xl border bg-muted/30 p-2 text-sm">
    {preview ? <img src={preview} alt={item.file.name} className="h-12 w-12 rounded-lg object-cover" /> : <FileText className="h-7 w-7 shrink-0 text-muted-foreground" />}
    <div className="min-w-0"><div className="max-w-48 truncate" title={item.file.name}>{item.file.name}</div><div className="text-xs text-muted-foreground">{Math.ceil(item.file.size / 1024)} KB</div></div>
    <button type="button" disabled={disabled} aria-label={translate("Remove attachment {{name}}", { name: item.file.name })} className="rounded p-1 hover:bg-muted disabled:opacity-40" onClick={onRemove}><X className="h-4 w-4" /></button>
  </div>;
}

export function ChatAttachments({ items, onRemove, disabled }: { items: ChatAttachment[]; onRemove: (id: string) => void; disabled?: boolean }) {
  const { t: translate } = useTranslation();
  return items.length ? <div className="space-y-2"><div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">{items.map(item => <AttachmentTile key={item.id} item={item} disabled={disabled} onRemove={() => onRemove(item.id)} />)}</div>{disabled && <p role="status" className="text-xs text-muted-foreground">{translate("Uploading attachments and submitting message…")}</p>}</div> : null;
}
