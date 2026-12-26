import { getApiError } from './model';

export const audienceSessionKey = 'canevif-audience-session';
export const audienceSessionHeader = 'X-Canevif-Activity-Session';

const codePattern = /^(?:[0-9A-HJKMNP-TV-Z]{10}|[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5})$/u;
const scopePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

export function normalizeAudienceCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  const typed = value.trim();
  if (!/^[A-Za-z0-9-]+$/u.test(typed)) return null;
  const code = typed.toUpperCase();
  return codePattern.test(code) ? code.replace('-', '') : null;
}

export function isAudienceScope(value: unknown): value is string {
  return typeof value === 'string' && scopePattern.test(value);
}

export function audienceLink(code: string): string {
  const link = new URL('/participer', window.location.origin);
  link.hash = 'code=' + code;
  return link.href;
}

export class AudienceHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export async function audienceRequest<T>(path: string, options: {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: object;
  signal: AbortSignal;
  fallback: string;
}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.any([options.signal, AbortSignal.timeout(8000)]),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = response.status < 500 ? getApiError(result, options.fallback) : options.fallback;
    throw new AudienceHttpError(response.status, message);
  }
  if (!result || typeof result !== 'object') throw new Error(options.fallback);
  return result as T;
}
