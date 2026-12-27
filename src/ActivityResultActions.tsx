import { useId, useLayoutEffect, useRef, useState } from 'react';
import { getApiError } from './model';
import './activity-result-actions.css';
import { languageHeader, t } from './i18n/text.ts';

interface Props {
  boardId: string;
  accountId: string;
  activityId: string;
  draftScope?: string;
  attemptCache: ActivityResultAttemptCache;
  getCenter: () => { x: number; y: number };
  onInserted: (ids: string[]) => void;
}

type Format = 'table' | 'notes';
type Attempt = { format: Format; x: number; y: number; requestId: string; draftScope: string };
export type ActivityResultAttemptCache = Map<string, Attempt>;
type Receipt = { objectIds: string[]; firstRevision: number; lastRevision: number };
type Feedback = { kind: 'error' | 'status'; text: string };

const actions = [
  ['table', t('Ajouter les résultats en grilles')],
  ['notes', t('Ajouter les résultats en post-it')],
] as const;
const pendingReceipt = t('L’ajout n’a pas pu être confirmé. Réessayez pour vérifier la même demande.');
const accessDenied = new Set([401, 403, 404, 410]);
const retryable = new Set([408, 425, 429]);
const attemptKey = (activityId: string, format: Format) => `${activityId}:${format}`;

function readReceipt(value: unknown): Receipt | null {
  if (!value || typeof value !== 'object') return null;
  const { objectIds, firstRevision, lastRevision } = value as Partial<Receipt>;
  if (!Array.isArray(objectIds) || !objectIds.length || objectIds.some(id => typeof id !== 'string' || !id) ||
      typeof firstRevision !== 'number' || !Number.isSafeInteger(firstRevision) || firstRevision < 1 ||
      typeof lastRevision !== 'number' || !Number.isSafeInteger(lastRevision) || lastRevision < firstRevision) return null;
  return { objectIds, firstRevision, lastRevision };
}

function ScopedActivityResultActions({ boardId, accountId, activityId, draftScope, attemptCache, getCenter, onInserted }: Props) {
  const confirmationId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const [format, setFormat] = useState<Format | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const canWrite = Boolean(draftScope) && !denied;
  const retry = Boolean(format && draftScope && attemptCache.get(attemptKey(activityId, format))?.draftScope === draftScope);

  useLayoutEffect(() => {
    if (draftScope) {
      for (const [key, attempt] of attemptCache) {
        if (attempt.draftScope !== draftScope) attemptCache.delete(key);
      }
    }
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [activityId, attemptCache, draftScope]);

  useLayoutEffect(() => {
    if (busy) return;
    if (format) {
      (feedback?.kind === 'error' && retry ? confirm : cancel).current?.focus();
    } else if (opener.current) {
      (opener.current.disabled ? panel.current : opener.current)?.focus();
      opener.current = null;
    }
  }, [busy, feedback, format, retry]);

  async function publish() {
    if (!draftScope || denied || !format || active.current) return;
    const key = attemptKey(activityId, format);
    let attempt = attemptCache.get(key);
    if (!attempt || attempt.draftScope !== draftScope) {
      const { x, y } = getCenter();
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        setFormat(null);
        setFeedback({ kind: 'error', text: t('La vue du tableau est indisponible. Réessayez.') });
        return;
      }
      attempt = { format, x, y, requestId: crypto.randomUUID(), draftScope };
      attemptCache.set(key, attempt);
    }
    const controller = new AbortController();
    active.current = controller;
    const isCurrent = () => active.current === controller && !controller.signal.aborted;
    const canAccept = () => isCurrent() && attemptCache.get(key) === attempt;
    setBusy(true);
    setFeedback(null);
    let inserted: string[] | undefined;

    try {
      const path = `/api/boards/${encodeURIComponent(boardId)}/activities/${encodeURIComponent(activityId)}`;
      const response = await fetch(path, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { ...languageHeader(), 'Content-Type': 'application/json', 'X-Canevif-Account': accountId },
        body: JSON.stringify(attempt), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!canAccept()) return;
      if (!response.ok) {
        if (response.status >= 500 || retryable.has(response.status)) {
          setFeedback({ kind: 'error', text: pendingReceipt });
          return;
        }
        if (accessDenied.has(response.status)) {
          for (const [kind] of actions) attemptCache.delete(attemptKey(activityId, kind));
          setDenied(true);
        } else attemptCache.delete(key);
        setFormat(null);
        setFeedback({ kind: 'error', text: getApiError(data, t('Les résultats n’ont pas pu être ajoutés au tableau.')) });
        return;
      }
      const receipt = readReceipt(data);
      if (!receipt) {
        setFeedback({ kind: 'error', text: pendingReceipt });
        return;
      }
      inserted = receipt.objectIds;
      attemptCache.delete(key);
      setFormat(null);
      setFeedback({ kind: 'status', text: t('Résultats ajoutés au tableau.') });
    } catch {
      if (canAccept()) setFeedback({ kind: 'error', text: pendingReceipt });
    } finally {
      if (isCurrent()) {
        active.current = null;
        setBusy(false);
      }
    }
    if (inserted) onInserted(inserted);
  }

  return <div ref={panel} className="activity-result-actions" role="group" aria-label={t('Publication des résultats')} tabIndex={-1}>
    <div className="activity-result-action-buttons">
      {actions.map(([kind, label]) => <button key={kind} type="button" className="button button-secondary"
        disabled={!canWrite || busy || format !== null} onClick={event => {
          opener.current = event.currentTarget;
          setFeedback(null);
          setFormat(kind);
        }}>{label}</button>)}
    </div>
    {format && <div className="activity-result-confirmation" role="group" aria-labelledby={confirmationId}>
      <p id={confirmationId}>{t('Toutes les personnes qui ont accès au tableau pourront voir ces résultats agrégés.')}</p>
      {retry && !busy && !feedback && <p>{pendingReceipt}</p>}
      <div className="activity-result-action-buttons">
        <button ref={cancel} type="button" className="button button-secondary" disabled={busy} onClick={() => {
          setFormat(null);
          setFeedback(null);
        }}>{t('Annuler')}</button>
        <button ref={confirm} type="button" className="button button-primary" disabled={!canWrite || busy} onClick={() => void publish()}>
          {busy ? t('Ajout en cours…') : retry ? t('Réessayer l’ajout') : t('Confirmer l’ajout')}
        </button>
      </div>
    </div>}
    {busy && <p role="status">{t('Ajout des résultats au tableau…')}</p>}
    {feedback && <p className={feedback.kind === 'error' ? 'form-error' : undefined}
      role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
  </div>;
}

export default function ActivityResultActions(props: Props) {
  return <ScopedActivityResultActions {...props}
    key={JSON.stringify([props.boardId, props.accountId, props.activityId, props.draftScope ?? null])}/>;
}
