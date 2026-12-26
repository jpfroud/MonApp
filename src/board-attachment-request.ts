import { getApiError } from './model';
import { t } from './i18n/text.ts';

export class AttachmentError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message); }
}

export async function attachmentRequest(path: string, options: RequestInit, fallback: string) {
  const response = await fetch(path, { ...options, credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
  if (!response.ok) {
    const error = response.status < 500 ? await response.json().catch(() => null) as { code?: string } | null : null;
    throw new AttachmentError(response.status, error?.code, getApiError(error, fallback));
  }
  return response;
}

export function sendBoardAttachment(path: string, id: string, name: string, content: Blob, headers: Record<string, string>, signal: AbortSignal) {
  return attachmentRequest(`${path}/${encodeURIComponent(id)}`, {
    method: 'PUT', body: content, signal,
    headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent(name) },
  }, t('L’envoi du fichier a échoué.'));
}
