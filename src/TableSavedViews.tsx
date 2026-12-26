import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { tableViewLimit, tableViewName, tableViewNameLimit, type SavedTableView } from './table-saved-view';
import { openTableViewStorage, type TableViewContext, type TableViewItem, type TableViewScope, type TableViewStorage } from './table-saved-view-storage';
import { locale, t } from './i18n/text.ts';

type Props = {
  scope: TableViewScope;
  protectAccess: TableViewContext['protectAccess'];
  localKeyMode: NonNullable<TableViewContext['localKeyMode']>;
  ready: boolean;
  saveReady: boolean;
  capture: (name: string) => Promise<SavedTableView | null>;
  project: (view: SavedTableView, assertCurrent: () => void) => Promise<boolean>;
  clearProjection: () => void;
};

type DisplayLease = Pick<TableViewStorage, 'signal' | 'assertCurrent'> & { release: () => void };

export default function TableSavedViews({ scope, protectAccess, localKeyMode, ready, saveReady, capture, project, clearProjection }: Props) {
  const current = useRef<AbortController | null>(null);
  const displayed = useRef<Pick<TableViewStorage, 'mode' | 'keyId'> | undefined>(undefined);
  const displayLease = useRef<DisplayLease | undefined>(undefined);
  const appliedBoardView = useRef(false);
  const [views, setViews] = useState<TableViewItem[]>();
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const selected = views?.find(view => view.id === selectedId);
  const label = tableViewName(name);

  useLayoutEffect(() => () => {
    current.current?.abort();
    displayLease.current?.release();
    if (appliedBoardView.current) clearProjection();
  }, [clearProjection]);

  function hideViews() {
    displayLease.current?.release();
    displayLease.current = undefined;
    displayed.current = undefined;
    if (appliedBoardView.current) {
      appliedBoardView.current = false;
      clearProjection();
    }
    setViews(undefined);
    setSelectedId('');
    setName('');
  }

  async function run(action: (storage: TableViewStorage, assertCurrent: () => void) => Promise<void>, loading = false) {
    if (current.current) return;
    const controller = new AbortController();
    const access = protectAccess(controller.signal);
    if (access.aborted) return;
    current.current = controller;
    setBusy(true);
    setFeedback(undefined);
    let retain = false;
    try {
      const previous = loading ? undefined : displayLease.current;
      previous?.assertCurrent();
      const signal = previous ? AbortSignal.any([access, previous.signal]) : access;
      const storage = await openTableViewStorage(scope, localKeyMode, signal);
      const sameLane = displayed.current?.mode === storage.mode && displayed.current.keyId === storage.keyId;
      if (!loading && !sameLane) {
        hideViews();
        throw new Error(t('La protection des vues a changé.'));
      }
      if (loading && displayed.current && !sameLane) hideViews();
      const assertCurrent = () => { previous?.assertCurrent(); storage.assertCurrent(); };
      assertCurrent();
      await action(storage, assertCurrent);
      assertCurrent();
      if (loading) {
        displayLease.current?.release();
        displayLease.current = undefined;
        displayed.current = { mode: storage.mode, keyId: storage.keyId };
        if (storage.mode === 'sso') {
          const { signal, assertCurrent } = storage;
          const expire = () => {
            hideViews();
            setFeedback({ error: true, message: t('La preuve d’accès aux vues a expiré. Réessayez.') });
          };
          displayLease.current = { signal, assertCurrent, release: () => {
            signal.removeEventListener('abort', expire);
            controller.abort();
          } };
          signal.addEventListener('abort', expire, { once: true });
          retain = true;
        }
      }
    } catch {
      if (!controller.signal.aborted && localKeyMode === 'board' && displayed.current) hideViews();
      if (!access.aborted) setFeedback({ error: true, message: t('Les vues sur cet appareil sont indisponibles. Réessayez.') });
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
      if (!retain) controller.abort();
    }
  }

  async function reload(storage: TableViewStorage) {
    const next = await storage.read();
    storage.assertCurrent();
    setViews(next);
    setSelectedId(currentId => next.some(view => view.id === currentId) ? currentId : '');
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!label || !saveReady || !views || views.length >= tableViewLimit) return;
    void run(async (storage, assertCurrent) => {
      if (views.some(view => !view.unreadable && view.name.localeCompare(label, locale, { sensitivity: 'accent' }) === 0)) {
        setFeedback({ error: true, message: t('Une vue porte déjà ce nom.') });
        return;
      }
      const view = await capture(label);
      assertCurrent();
      if (!view) {
        setFeedback({ error: true, message: t('Complétez les filtres avant d’enregistrer la vue.') });
        return;
      }
      const saved = await storage.save(view);
      assertCurrent();
      if (!saved) {
        await reload(storage);
        storage.assertCurrent();
        setFeedback({ error: true, message: t('La grille accepte huit vues sur cet appareil.') });
        return;
      }
      setViews(currentViews => [...(currentViews ?? []), saved].sort((a, b) => a.name.localeCompare(b.name, locale)));
      setSelectedId(saved.id);
      setName('');
      setFeedback({ message: t('Vue enregistrée.') });
    });
  }

  return <details className="table-editor-columns table-saved-views" onToggle={event => {
    if (event.currentTarget.open) void run(reload, true);
  }}>
    <summary>{t('Vues sur cet appareil')}</summary>
    <div className="table-editor-column-settings">
      <p>{t('Retrouvez votre présentation et ses réglages de grille, de Kanban ou de chronologie sur cet appareil.')}</p>
      <div className="table-editor-view">
        <label>{t('Vue enregistrée')}
          <select value={selectedId} disabled={busy || !views?.length} onChange={event => setSelectedId(event.currentTarget.value)}>
            <option value="">{t('Choisir une vue')}</option>
            {views?.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}
          </select>
        </label>
      </div>
      <div className="table-editor-actions">
        <button className="button button-secondary" type="button" disabled={busy || !selected || selected.unreadable || !ready} onClick={() => {
          if (selected && !selected.unreadable) void run(async (_storage, assertCurrent) => {
            const applied = await project(selected, assertCurrent);
            if (applied) appliedBoardView.current = localKeyMode === 'board';
            assertCurrent();
            setFeedback(applied ? { message: t('Vue appliquée.') } : {
              error: true, message: t('Les colonnes de cette vue ont changé. Choisissez une autre vue ou enregistrez la vue actuelle.'),
            });
          });
        }}>{t('Appliquer la vue')}</button>
        <button className="text-button" type="button" disabled={busy || !selected} onClick={() => {
          if (selected) void run(async storage => {
            await storage.remove(selected.id);
            storage.assertCurrent();
            setViews(currentViews => currentViews?.filter(view => view.id !== selected.id));
            setSelectedId('');
            setFeedback({ message: t('Vue supprimée.') });
          });
        }}>{t('Supprimer la vue')}</button>
      </div>
      <form className="table-editor-view table-saved-views-form" onSubmit={save}>
        <label>{t('Nom de la nouvelle vue')}
          <input value={name} maxLength={tableViewNameLimit} disabled={busy || !saveReady || !views || views.length >= tableViewLimit}
            onChange={event => setName(event.currentTarget.value)}/>
        </label>
        <button className="button button-secondary" type="submit"
          disabled={busy || !label || !saveReady || !views || views.length >= tableViewLimit}>{t('Enregistrer la vue actuelle')}</button>
      </form>
      {views?.length === tableViewLimit && <p>{t('La grille accepte huit vues sur cet appareil.')}</p>}
      {selected?.unreadable && <p>{t('Cette vue est illisible. Vous pouvez la supprimer.')}</p>}
      {!ready && <p>{t('Enregistrez ou annulez les changements de colonnes pour utiliser une vue.')}</p>}
      {!views && feedback?.error && <button type="button" className="text-button" disabled={busy} onClick={() => void run(reload, true)}>{t('Réessayer')}</button>}
      {feedback?.error ? <p className="form-error" role="alert">{feedback.message}</p>
        : <p className="table-editor-status" role="status">{busy ? t('Préparation des vues…') : feedback?.message ?? ''}</p>}
    </div>
  </details>;
}
