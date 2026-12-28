import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Activity } from './Activities';
import { getApiError } from './model';
import './activity-history.css';
import { locale, plural, t } from './i18n/text.ts';

interface ActivityHistoryProps {
  boardId: string;
  accountId: string;
  renderActivity: (activity: Activity) => ReactNode;
}

interface HistoryEntry {
  id: string;
  kind: Activity['kind'];
  prompt: string;
  openedAt: number;
  closedAt: number;
  responseCount: number;
}

interface HistoryPage { entries: HistoryEntry[]; nextBefore: string | null }
type HistoryContent = { kind: 'page'; page: HistoryPage } | { kind: 'detail'; activity: Activity };
interface HistoryLoad { url: string; content?: HistoryContent; busy: boolean; error?: string }

const pageLimit = 20;
const unavailable = t('L’historique est momentanément indisponible.');
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const kinds: Record<Activity['kind'], string> = {
  scale: t('Échelle'), text: t('Texte libre'), words: t('Nuage de mots'), rank: t('Classement'), matrix: t('Matrice'), quiz: t('Quiz'), poll: t('Sondage'),
};
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value);
}

function isKind(value: unknown): value is Activity['kind'] {
  return typeof value === 'string' && Object.hasOwn(kinds, value);
}

function isDate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const accessLost = (status: number) => status === 401 || status === 403 || status === 404;

function isEntry(value: unknown): value is HistoryEntry {
  return isRecord(value) && isUuid(value.id) && isKind(value.kind) && typeof value.prompt === 'string' &&
    isDate(value.openedAt) && isDate(value.closedAt) && isCount(value.responseCount);
}

function readContent(value: unknown, selection: string | null): HistoryContent {
  if (isRecord(value)) {
    if (selection === null) {
      const { entries, nextBefore } = value;
      if (Array.isArray(entries) && entries.length <= pageLimit && entries.every(isEntry) &&
        (nextBefore === null || isUuid(nextBefore))) return { kind: 'page', page: { entries, nextBefore } };
    } else {
      const { activity } = value;
      if (isRecord(activity) && activity.id === selection && activity.active === false && isKind(activity.kind) &&
        typeof activity.prompt === 'string' && isRecord(activity.settings) && isRecord(activity.results) &&
        isCount(activity.results.responseCount) && Array.isArray(activity.results.entries)) {
        return { kind: 'detail', activity: activity as Activity };
      }
    }
  }
  throw new Error(unavailable);
}

class ActivityHistoryError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function requestHistory(url: string, accountId: string, signal: AbortSignal, selection: string | null) {
  const response = await fetch(url, {
    headers: { 'X-Canevif-Account': accountId }, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (accessLost(response.status)) throw new ActivityHistoryError(response.status, unavailable);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ActivityHistoryError(response.status, response.status < 500 ? getApiError(payload, unavailable) : unavailable);
  }
  return readContent(payload, selection);
}

function HistoryPanel({ boardId, accountId, renderActivity, onClose, panelId }: ActivityHistoryProps & { onClose: () => void; panelId: string }) {
  const [pages, setPages] = useState<(string | null)[]>([null]);
  const [selection, setSelection] = useState<string | null>(null);
  const [load, setLoad] = useState<HistoryLoad>();
  const [denied, setDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const returnToEntry = useRef<string | null>(null);
  const cursor = pages.at(-1);
  const path = `/api/boards/${encodeURIComponent(boardId)}/activities`;
  const query = `limit=${pageLimit}${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`;
  const url = selection ? `${path}/${encodeURIComponent(selection)}` : `${path}/history?${query}`;
  const current = load?.url === url ? load : undefined;
  const page = current?.content?.kind === 'page' ? current.content.page : undefined;
  const activity = current?.content?.kind === 'detail' ? current.content.activity : undefined;
  const canGoOlder = !!page?.nextBefore && !pages.includes(page.nextBefore);
  const busy = !denied && (current?.busy ?? true);

  useEffect(() => { heading.current?.focus(); }, [url, denied]);

  useEffect(() => {
    if (!page || !returnToEntry.current) return;
    if (document.activeElement === heading.current) buttons.current.get(returnToEntry.current)?.focus();
    returnToEntry.current = null;
  }, [page]);

  useEffect(() => {
    if (denied) return;
    const controller = new AbortController();
    let reading = false;

    async function refresh() {
      if (controller.signal.aborted || reading) return;
      reading = true;
      setLoad(previous => ({ url, busy: true, content: previous?.url === url ? previous.content : undefined }));
      try {
        const content = await requestHistory(url, accountId, controller.signal, selection);
        if (!controller.signal.aborted) setLoad({ url, content, busy: false });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ActivityHistoryError && accessLost(error.status)) {
          returnToEntry.current = null;
          setLoad(undefined);
          setSelection(null);
          setPages([null]);
          setDenied(true);
        } else {
          const message = error instanceof ActivityHistoryError ? error.message : unavailable;
          setLoad(previous => ({ url, busy: false, error: message, content: previous?.url === url ? previous.content : undefined }));
        }
      } finally {
        reading = false;
      }
    }

    function revisit() {
      if (!document.hidden) void refresh();
    }

    void refresh();
    window.addEventListener('focus', revisit);
    window.addEventListener('pageshow', revisit);
    document.addEventListener('visibilitychange', revisit);
    return () => {
      controller.abort();
      window.removeEventListener('focus', revisit);
      window.removeEventListener('pageshow', revisit);
      document.removeEventListener('visibilitychange', revisit);
    };
  }, [url, accountId, selection, denied, attempt]);

  function back() {
    returnToEntry.current = selection;
    setSelection(null);
  }

  function retry() {
    setDenied(false);
    setAttempt(currentAttempt => currentAttempt + 1);
  }

  return <section id={panelId} className="activity-history-panel" aria-labelledby={`${panelId}-title`} onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    if (selection) back();
    else onClose();
  }}>
    <header className="activity-history-header">
      <h4 id={`${panelId}-title`} ref={heading} tabIndex={-1}>{selection ? t('Détail de l’activité') : t('Activités clôturées')}</h4>
      <button className="workshop-text-button" type="button" onClick={onClose}>{t('Fermer l’historique')}</button>
    </header>
    {selection && <button className="workshop-text-button activity-history-back" type="button" onClick={back}>{t('Retour à la liste')}</button>}
    {denied && <div className="workshop-sync-error">
      <p role="alert">{t('L’historique de ce tableau n’est plus accessible.')}</p>
      <button className="workshop-text-button" type="button" onClick={retry}>{t('Réessayer')}</button>
    </div>}
    {current?.error && <div className="workshop-sync-error">
      <p role="alert">{current.error}</p>
      <button className="workshop-text-button" type="button" onClick={retry}>{t('Réessayer')}</button>
    </div>}
    {busy && !current?.content && <p className="workshop-muted" role="status">{selection ? t('Chargement de l’activité…') : t('Chargement de l’historique…')}</p>}
    {page && (page.entries.length ? <ul className="activity-history-list">
      {page.entries.map(entry => {
        const promptId = `${panelId}-${entry.id}-prompt`;
        const summaryId = `${panelId}-${entry.id}-summary`;
        const closedAt = new Date(entry.closedAt);
        return <li key={entry.id}>
          <button type="button" className="activity-history-entry" aria-labelledby={promptId} aria-describedby={summaryId}
            ref={node => { if (node) buttons.current.set(entry.id, node); else buttons.current.delete(entry.id); }}
            onClick={() => setSelection(entry.id)}>
            <span id={promptId} className="activity-history-prompt">{entry.prompt}</span>
            <span id={summaryId} className="activity-history-meta">
              {kinds[entry.kind]} · <time dateTime={closedAt.toISOString()}>{dateFormat.format(closedAt)}</time> · {(entry.responseCount ? plural(entry.responseCount, '1 réponse', '{count} réponses', { count: entry.responseCount }) : t('0 réponse'))}
            </span>
          </button>
        </li>;
      })}
    </ul> : <p className="workshop-muted">{t('Aucune activité clôturée.')}</p>)}
    {!denied && !selection && (pages.length > 1 || canGoOlder) && <nav className="activity-history-pages" aria-label={t('Pages de l’historique')}>
      {pages.length > 1 && <button className="workshop-text-button" type="button" onClick={() => setPages(previous => previous.slice(0, -1))}>{t('Activités plus récentes')}</button>}
      {canGoOlder && <button className="workshop-text-button" type="button" disabled={busy} onClick={() => {
        const next = page?.nextBefore;
        if (next) setPages(previous => previous.includes(next) ? previous : [...previous, next]);
      }}>{t('Activités plus anciennes')}</button>}
    </nav>}
    {activity && renderActivity(activity)}
  </section>;
}

function ActivityHistoryDisclosure(props: ActivityHistoryProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="activity-history">
    <button ref={trigger} className="button button-secondary workshop-button" type="button" aria-expanded={open}
      aria-controls={open ? panelId : undefined} onClick={() => { if (open) close(); else setOpen(true); }}>{t('Historique des activités')}</button>
    {open && <HistoryPanel {...props} onClose={close} panelId={panelId}/>}
  </div>;
}

export default function ActivityHistory(props: ActivityHistoryProps) {
  return <ActivityHistoryDisclosure key={`${props.boardId}:${props.accountId}`} {...props}/>;
}
