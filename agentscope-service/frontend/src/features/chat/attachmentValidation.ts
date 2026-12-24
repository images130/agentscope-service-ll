/* Copyright 2024-2026 the original author or authors.
 * Licensed under the Apache License, Version 2.0.
 */

const CHAT_FILE_ACCEPT = /\.(png|jpe?g|webp|gif|txt|md|csv|json|xml|html?|pdf|docx?|xlsx?|pptx?|rtf|log|ya?ml)$/i;
export function attachmentError(files: File[], existing: number): string | undefined {
  if (files.length + existing > 5) return 'Attach up to five files per message.';
  if (files.some(file => file.size > 16 * 1024 * 1024)) return 'Each attachment must be no larger than 16 MB.';
  if (files.some(file => !CHAT_FILE_ACCEPT.test(file.name))) return 'This attachment type is not supported.';
}
