import { useEffect, useState } from 'react';
import type { BoardEmbedState, PublishedBoard } from './BoardEmbed';
import { languageHeader, t } from './i18n/text.ts';
import { readHiddenSteps } from './outline/step-label';

const readInterval = 4_000;
const maximumLease = 8_000;
const etagFormat = /^"[0-9a-f]{64}"$/u;

export function useLiveBoardEmbed(id: string | undefined, token: string, attempt: number): BoardEmbedState {
  const [state, setState] = useState<BoardEmbedState>({ phase: 'checking' });

  useEffect(() => {
    if (!id) return;
    const lifetime = new AbortController();
    const path = '/api/embeds/live/' + encodeURIComponent(id);
    let request: AbortController | undefined;
    let timer: number | undefined;
    let observed: PublishedBoard | undefined;
    let etag: string | undefined;
    let deadline: { monotonic: number; wall: number } | undefined;
    let withdrawn = false;
    setState({ phase: 'checking' });

    function hide(phase: 'checking' | 'retry' | 'unavailable') {
      request?.abort();
      request = undefined;
      window.clearTimeout(timer);
      observed = undefined;
      deadline = undefined;
      etag = undefined;
      setState({ phase });
    }

    function checkLease() {
      window.clearTimeout(timer);
      if (!deadline) return;
      const remaining = Math.min(deadline.monotonic - performance.now(), deadline.wall - Date.now());
      if (remaining <= 0) hide('retry');
      else timer = window.setTimeout(checkLease, Math.min(1_000, Math.ceil(remaining)));
    }

    async function read() {
      if (request || withdrawn || lifetime.signal.aborted || document.hidden) return;
      const owner = new AbortController();
      request = owner;
      const started = { wall: Date.now(), monotonic: performance.now() };
      const headers = { ...languageHeader(), Authorization: 'Bearer ' + token, ...(etag && { 'If-None-Match': etag }) };
      const signal = AbortSignal.any([lifetime.signal, owner.signal, AbortSignal.timeout(3_500)]);
      try {
        const response = await fetch(path, { credentials: 'omit', cache: 'no-store', redirect: 'error', headers, signal });
        if (request !== owner || lifetime.signal.aborted) return;
        if ([401, 403, 404, 410].includes(response.status)) {
          withdrawn = true;
          hide('unavailable');
          return;
        }
        const label = response.headers.get('etag');
        const duration = Number(response.headers.get('x-canevif-view-lease-ms'));
        if ((!response.ok && response.status !== 304) || !label || !etagFormat.test(label) ||
          !Number.isSafeInteger(duration) || duration <= 0 || duration > maximumLease) throw new Error(t('Bail de publication invalide.'));
        const unchanged = response.status === 304;
        if (unchanged && (!observed || etag !== label)) throw new Error(t('Réponse conditionnelle invalide.'));
        const content: PublishedBoard = unchanged ? observed! : await response.json();
        if (request !== owner || lifetime.signal.aborted) return;
        if (typeof content?.title !== 'string' || !Array.isArray(content.objects) || !Array.isArray(content.frameIds)
          || !Number.isFinite(Date.parse(content.expiresAt))) throw new Error(t('La publication est illisible.'));
        deadline = { wall: started.wall + duration, monotonic: started.monotonic + duration };
        if (deadline.wall <= Date.now() || deadline.monotonic <= performance.now()) { hide('retry'); return; }
        checkLease();
        if (!unchanged) {
          observed = { ...content, objects: readHiddenSteps(content.objects) };
          etag = label;
          setState({ phase: 'ready', board: observed });
        }
      } catch {
        if (request === owner && !lifetime.signal.aborted) hide('retry');
      } finally {
        if (request === owner) request = undefined;
      }
    }

    const refresh = () => { checkLease(); void read(); };
    const offline = () => { if (!withdrawn) hide('retry'); };
    const visibility = () => {
      if (withdrawn) return;
      if (document.hidden) hide('checking');
      else refresh();
    };
    refresh();
    const interval = window.setInterval(refresh, readInterval);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      lifetime.abort();
      window.clearInterval(interval);
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [attempt, id, token]);

  return state;
}
