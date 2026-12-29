import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AudienceHttpError, audienceRequest, audienceSessionHeader } from './activity-audience';
import './audience-quiz-ranking.css';
import { locale, plural, t } from './i18n/text.ts';
import { pseudonymText } from './audience-pseudonym.ts';

type Clock = { monotonic: number; wall: number };
type RankingLine = { pseudonym: string; rank: number; points: number };
type Projection = { expiresInMs: number } & (
  { state: 'unavailable' | 'consent-available' | 'consent-locked' | 'joined' } |
  { state: 'published'; entries: RankingLine[]; mine: RankingLine | null; nextCursor: string | null }
);
type Page = { cursor: string | null; number: number };

const firstPage: Page = { cursor: null, number: 1 };
const path = '/api/audience/quiz-ranking';
const failure = t('Impossible de consulter le classement pour le moment.');
const pointsFormat = new Intl.NumberFormat(locale);
const maxLifetime = 60 * 60 * 1000;
const clock = (): Clock => ({ monotonic: performance.now(), wall: Date.now() });

function line(value: unknown): RankingLine {
  const { pseudonym, rank, points } = value as Partial<RankingLine> ?? {};
  if (typeof pseudonym !== 'string' || !pseudonym || typeof rank !== 'number' || !Number.isSafeInteger(rank)
    || rank < 1 || typeof points !== 'number' || !Number.isSafeInteger(points) || points < 0) throw new Error(failure);
  return { pseudonym, rank, points };
}

function view(value: unknown): Projection {
  const result = value as Partial<Projection> | null;
  const expiresInMs = result?.expiresInMs;
  if (typeof expiresInMs !== 'number' || !Number.isSafeInteger(expiresInMs) || expiresInMs < 0) throw new Error(failure);
  switch (result?.state) {
    case 'unavailable':
    case 'consent-available':
    case 'consent-locked':
    case 'joined':
      return { state: result.state, expiresInMs };
    case 'published': {
      const { entries, mine, nextCursor } = result;
      if (!Array.isArray(entries) || entries.length > 25
        || !(nextCursor === null || typeof nextCursor === 'string' && nextCursor.length > 0)) throw new Error(failure);
      return { state: 'published', expiresInMs, entries: entries.map(line), mine: mine === null ? null : line(mine), nextCursor };
    }
    default: throw new Error(failure);
  }
}

export default function AudienceQuizRanking({ scope, deadline, collecting }: { scope: string; deadline: Clock; collecting: boolean }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const initiatingButton = useRef<HTMLButtonElement>(null);
  const ordinaryDeadline = useRef(deadline);
  const controls = useRef<{ refresh: () => void; consent: () => void; go: (page: Page) => void; scheduleExpiry: () => void }>(null);
  const [ranking, setRanking] = useState<{ projection: Projection; page: Page } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    ordinaryDeadline.current = deadline;
    controls.current?.scheduleExpiry();
  }, [deadline]);
  useLayoutEffect(() => {
    const initiator = initiatingButton.current;
    initiatingButton.current = null;
    if (!initiator || !ranking || document.hidden) return;
    const focus = document.activeElement;
    if (focus === initiator || (focus === document.body && !initiator.isConnected)) heading.current?.focus();
  }, [ranking]);

  useEffect(() => {
    let active = true;
    let ended = false;
    let pending: AbortController | null = null;
    let pollTimer = 0;
    let expiryTimer = 0;
    let observedDeadline: Clock | null = null;
    let page = firstPage;

    function cancelRead() {
      window.clearTimeout(pollTimer);
      pending?.abort();
      pending = null;
    }

    function clear() {
      cancelRead();
      page = firstPage;
      initiatingButton.current = null;
      setRanking(null);
      setProblem('');
      setBusy(false);
    }

    function remaining() {
      const now = clock();
      return Math.min(
        Math.min(ordinaryDeadline.current.monotonic, observedDeadline?.monotonic ?? Infinity) - now.monotonic,
        Math.min(ordinaryDeadline.current.wall, observedDeadline?.wall ?? Infinity) - now.wall,
      );
    }

    function valid() {
      if (!active || ended) return false;
      if (remaining() > 0) return true;
      ended = true;
      window.clearTimeout(expiryTimer);
      clear();
      return false;
    }

    function scheduleExpiry() {
      window.clearTimeout(expiryTimer);
      if (!valid()) return false;
      expiryTimer = window.setTimeout(scheduleExpiry, Math.max(1, Math.ceil(remaining())));
      return true;
    }

    function refresh() {
      if (!pending) void load(page, 'refresh');
    }

    async function load(target: Page, action: 'refresh' | 'consent' | 'page') {
      if (!valid() || document.hidden) return;
      cancelRead();
      const request = new AbortController();
      pending = request;
      const initiator = action !== 'refresh' && document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
      if (action !== 'refresh') setBusy(true);
      const started = clock();
      try {
        const url = target.cursor ? `${path}?cursor=${encodeURIComponent(target.cursor)}` : path;
        const result = await audienceRequest<unknown>(url, {
          ...(action === 'consent' ? { method: 'POST', body: { consent: true } } : {}),
          headers: { [audienceSessionHeader]: scope }, fallback: failure, signal: request.signal,
        });
        if (pending !== request || !valid()) return;
        const projection = view(result);
        const lifetime = Math.min(maxLifetime, projection.expiresInMs);
        observedDeadline = {
          monotonic: Math.min(observedDeadline?.monotonic ?? Infinity, started.monotonic + lifetime),
          wall: Math.min(observedDeadline?.wall ?? Infinity, started.wall + lifetime),
        };
        if (!scheduleExpiry()) return;
        page = projection.state === 'published' ? target : firstPage;
        setProblem('');
        initiatingButton.current = initiator;
        setRanking(projection.state === 'unavailable' ? null : { projection, page });
      } catch (error) {
        if (pending !== request || !valid()) return;
        if (error instanceof AudienceHttpError && [401, 403, 404].includes(error.status)) {
          ended = true;
          window.clearTimeout(expiryTimer);
          clear();
          return;
        }
        page = firstPage;
        setRanking(null);
        const consentClosed = action === 'consent' && error instanceof AudienceHttpError && error.status === 409;
        setProblem(consentClosed ? t('L’inscription a été refusée. Le quiz reste accessible.') : failure);
      } finally {
        if (pending === request) {
          pending = null;
          setBusy(false);
          // Ordinary round reads already use the full polling budget while answers are collected.
          if (valid() && !collecting) pollTimer = window.setTimeout(refresh, 6000 * (0.85 + Math.random() * 0.3));
        }
      }
    }

    function onVisibilityChange() {
      if (document.hidden) clear();
      else refresh();
    }

    const current = { refresh, consent: () => void load(firstPage, 'consent'), go: (target: Page) => void load(target, 'page'), scheduleExpiry };
    controls.current = current;
    scheduleExpiry();
    refresh();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('pagehide', clear);
    return () => {
      active = false;
      if (controls.current === current) controls.current = null;
      cancelRead();
      window.clearTimeout(expiryTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('pagehide', clear);
    };
  }, [scope, collecting]);

  if (!ranking && !problem) return null;
  const projection = ranking?.projection;
  return <section className="workshop-card audience-quiz-ranking" aria-labelledby={id}>
    <header className="workshop-card-heading">
      <h2 id={id} ref={heading} tabIndex={-1}>{t('Classement du quiz')}</h2>
    </header>
    {problem && <div className="workshop-sync-error">
      <p role="status">{problem}</p>
      <button className="workshop-text-button" type="button" onClick={() => controls.current?.refresh()}>{t('Réessayer')}</button>
    </div>}
    {projection?.state === 'consent-available' && <>
      <p>{t('Après publication, les invités inscrits pourront voir votre pseudonyme, votre rang et votre score. Vous pouvez répondre au quiz avec ou sans inscription.')}</p>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => controls.current?.consent()}>
        {busy ? t('Inscription en cours…') : t('Participer au classement')}
      </button>
    </>}
    {projection?.state === 'consent-locked' && <p className="workshop-muted">{t('Les inscriptions au classement sont closes.')}</p>}
    {projection?.state === 'joined' && <p role="status">{t('Inscription confirmée. Votre résultat sera disponible après publication.')}</p>}
    {projection?.state === 'published' && ranking && <>
      <p className="audience-ranking-mine">
        <strong>{t('Votre résultat')}</strong> {projection.mine
          ? <>{plural(projection.mine.points, '{pseudonym}, rang {rank}, {points} point.', '{pseudonym}, rang {rank}, {points} points.', { pseudonym: pseudonymText(projection.mine.pseudonym), rank: projection.mine.rank, points: pointsFormat.format(projection.mine.points) })}</>
          : t('Vous n’avez pas de rang pour ce quiz.')}
      </p>
      {projection.entries.length ? <table>
        <caption>{t('Résultats publiés · page {number}', { number: ranking.page.number })}</caption>
        <thead><tr><th scope="col">{t('Rang')}</th><th scope="col">{t('Pseudonyme')}</th><th scope="col">{t('Points')}</th></tr></thead>
        <tbody>{projection.entries.map(entry => <tr key={entry.pseudonym}>
          <td>{entry.rank}</td><th scope="row">{pseudonymText(entry.pseudonym)}</th><td>{pointsFormat.format(entry.points)}</td>
        </tr>)}</tbody>
      </table> : <p>{t('Aucun participant classé.')}</p>}
      {(ranking.page.number > 1 || projection.nextCursor) && <nav className="audience-ranking-pages" aria-label={t('Pagination du classement')}>
        {ranking.page.number > 1 && <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => controls.current?.go(firstPage)}>{t('Première page')}</button>}
        {projection.nextCursor && <button type="button" className="button button-secondary" disabled={busy}
          onClick={() => controls.current?.go({ cursor: projection.nextCursor, number: ranking.page.number + 1 })}>{t('Page suivante')}</button>}
      </nav>}
    </>}
  </section>;
}
