import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { tableViewName, tableViewNameLimit, validSavedTableView, type SavedTableView } from './table-saved-view';
import { t } from './i18n/text.ts';

type SharedTableViewChange = { expectedTag: string | null; view: SavedTableView | null };
export type SharedTableViewState = { generation: number; tag: string | null; view: SavedTableView | null; unavailable: boolean };
export type SharedTableViewAccess = {
  canPublish: boolean;
  protectAccess: (signal: AbortSignal) => AbortSignal;
  assertCurrent: (writing: boolean) => void;
  request: (objectId: string, generation: number, change: SharedTableViewChange | undefined, signal: AbortSignal) => Promise<SharedTableViewState>;
};

type Props = {
  access: SharedTableViewAccess;
  objectId: string;
  generation: number;
  ready: boolean;
  writable: boolean;
  capture: (name: string) => Promise<SavedTableView | null>;
  project: (view: SavedTableView, assertCurrent: () => void) => Promise<boolean>;
  clearProjection: () => void;
};

export default function TableSharedView({ access, objectId, generation, ready, writable, capture, project, clearProjection }: Props) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SharedTableViewState>();
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const lifetime = useRef<{ signal: AbortSignal; release: () => void } | null>(null);
  const inFlight = useRef<AbortSignal | null>(null);
  const currentAccess = useRef(access);
  currentAccess.current = access;
  const protectAccess = access.protectAccess;

  const release = useCallback(() => {
    lifetime.current?.release();
    lifetime.current = null;
    inFlight.current = null;
  }, []);

  useLayoutEffect(() => () => { release(); clearProjection(); }, [protectAccess, release, clearProjection]);

  function start() {
    const controller = new AbortController();
    const signal = protectAccess(controller.signal);
    if (signal.aborted) return null;
    const hide = () => {
      release();
      clearProjection();
      setOpen(false);
      setState(undefined);
      setName('');
      setFeedback(undefined);
      setBusy(false);
    };
    signal.addEventListener('abort', hide, { once: true });
    lifetime.current = { signal, release: () => {
      signal.removeEventListener('abort', hide);
      controller.abort();
    } };
    return signal;
  }

  async function run(action: 'load' | 'open' | 'publish' | 'remove') {
    const signal = lifetime.current?.signal ?? (action === 'load' ? start() : null);
    if (!signal || signal.aborted || inFlight.current) return;
    const writing = action === 'publish' || action === 'remove';
    const assertCurrent = () => { signal.throwIfAborted(); currentAccess.current.assertCurrent(writing); };
    inFlight.current = signal;
    setBusy(true);
    setFeedback(undefined);
    try {
      assertCurrent();
      let change: SharedTableViewChange | undefined;
      if (writing) {
        if (!state) return;
        const view = action === 'publish' ? await capture(name) : null;
        assertCurrent();
        if (action === 'publish' && !view) throw new Error(t('Validez la disposition de la grille avant de publier.'));
        change = { expectedTag: state.tag, view };
      }
      const next = await currentAccess.current.request(objectId, generation, change, signal);
      assertCurrent();
      if (next.generation !== generation || (next.view !== null && !validSavedTableView(next.view))) {
        throw new Error(t('La réponse de la vue partagée est invalide.'));
      }
      if (action === 'open') {
        if (!next.view || next.tag !== state?.tag) throw new Error(t('La vue partagée a changé. Rechargez-la avant de l’ouvrir.'));
        if (!await project(next.view, assertCurrent)) throw new Error(t('Les colonnes de la vue ont changé.'));
        setFeedback({ message: t('Vue partagée ouverte.') });
      } else if (writing) {
        setName('');
        setFeedback({ message: next.view ? t('Vue partagée publiée.') : t('Vue partagée retirée.') });
      }
      setState(next);
    } catch (error) {
      if (!signal.aborted) {
        setState(undefined);
        setFeedback({ error: true, message: error instanceof Error ? error.message : t('La vue partagée est indisponible.') });
      }
    } finally {
      if (inFlight.current === signal) {
        inFlight.current = null;
        if (!signal.aborted) setBusy(false);
      }
    }
  }

  const canPublish = access.canPublish && writable;
  const hasPublication = !!state?.view || !!state?.unavailable;
  return <details className="table-editor-columns" open={open} onToggle={event => {
    const next = event.currentTarget.open;
    setOpen(next);
    if (next) void run('load');
    else { release(); setState(undefined); setName(''); setFeedback(undefined); setBusy(false); }
  }}>
    <summary>{t('Vue partagée de la grille')}</summary>
    {open && <div className="table-editor-column-settings">
      {state && <p>{state.view ? state.view.name : state.unavailable
        ? t('Les colonnes de la vue publiée ne correspondent plus à la grille.') : t('Aucune vue publiée.')}</p>}
      <div className="table-editor-actions">
        {state?.view && <button className="button button-secondary" type="button" disabled={busy || !ready}
          onClick={() => void run('open')}>{t('Ouvrir la vue partagée')}</button>}
        {canPublish && hasPublication && <button className="text-button" type="button" disabled={busy}
          onClick={() => void run('remove')}>{t('Retirer la vue partagée')}</button>}
        {(!state && !busy) && <button className="text-button" type="button" onClick={() => void run('load')}>{t('Recharger la vue partagée')}</button>}
      </div>
      {canPublish && state && <form className="table-editor-view table-saved-views-form" onSubmit={event => {
        event.preventDefault();
        if (!busy && ready && tableViewName(name)) void run('publish');
      }}>
        <p>{t('La publication partage la disposition actuelle, sans les recherches ni les filtres.')}</p>
        <label>{t('Nom de la vue partagée')}
          <input value={name} onChange={event => setName(event.currentTarget.value)} maxLength={tableViewNameLimit}/>
        </label>
        <button className="button button-secondary" type="submit" disabled={busy || !ready || !tableViewName(name)}>
          {hasPublication ? t('Remplacer la vue partagée') : t('Publier la vue partagée')}
        </button>
      </form>}
      {feedback?.error ? <p className="form-error" role="alert">{feedback.message}</p>
        : <p className="table-editor-status" role="status">{busy ? t('Chargement de la vue partagée…') : feedback?.message ?? ''}</p>}
    </div>}
  </details>;
}
