import { heldWriting, savedWriting } from './typing/open-drafts';
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { normalizeTableFieldState, sameTableFieldState, type TableFieldState } from '../server/table-field-data.mjs';
import { normalizeTypedTablePresentation } from '../server/table-view-schema.mjs';
import { tableTextLimit } from '../server/table-text.mjs';
import type { ApiRequest } from './model';
import { syncedCopyLeaseDuration } from './synced-copy-lease';
import TableEditor from './TableEditor';
import type { SyncedTablePresentation, TableViewPresentation } from './table-saved-view';
import { t } from './i18n/text.ts';

type TableView = { text: string | null; columnFields: TableFieldState; adjustable: boolean; savedPresentation?: SyncedTablePresentation };
type ViewDeadline = { deadline: number; wallDeadline: number };
type TableSnapshot = { table: TableView; expires?: ViewDeadline };
type TableNotice = { message: string; rejectedScope?: string };
type Props = {
  boardId: string;
  accountId: string;
  objectId: string;
  projectionDeadline: number;
  projectionWallDeadline: number;
  canAdjustHere: boolean;
  /** Une manche privée est en cours sur ce tableau, au moment où l’on enregistre. */
  privateRound: () => boolean;
  draftScope?: string;
  request: ApiRequest;
  refreshProjection: () => void;
};

function readPresentation(value: SyncedTablePresentation | undefined, sourceGeneration: number) {
  if (!value) return undefined;
  const { copyGeneration, tag, writable } = value;
  const presentation = value.presentation === null ? null : normalizeTypedTablePresentation(value.presentation);
  if (!Number.isSafeInteger(copyGeneration) || copyGeneration <= 0 || value.sourceGeneration !== sourceGeneration
      || (tag !== null && (typeof tag !== 'string' || tag.length !== 36)) || typeof writable !== 'boolean'
      || (value.presentation !== null && !presentation)) {
    throw new Error(t('Disposition de grille synchronisée indisponible.'));
  }
  return { copyGeneration, sourceGeneration, tag, writable, presentation };
}

function readTable(value: TableView): TableView {
  if (!value || typeof value.adjustable !== 'boolean' ||
      (value.text !== null && (typeof value.text !== 'string' || value.text.length > tableTextLimit))) {
    throw new Error(t('Grille synchronisée indisponible.'));
  }
  const columnFields = normalizeTableFieldState(value.columnFields);
  const savedPresentation = value.adjustable && columnFields.fields ? readPresentation(value.savedPresentation, columnFields.generation) : undefined;
  return { text: value.text, adjustable: value.adjustable, columnFields, savedPresentation };
}

function freshProjection({ deadline, wallDeadline }: ViewDeadline) {
  return navigator.onLine && document.visibilityState === 'visible' && performance.now() < deadline && Date.now() < wallDeadline;
}

function writeScopeRejected(status: number | undefined, code: string | undefined) {
  return status === 401 || code === 'write_scope_changed' || code === 'synced_copy_account_changed';
}

function observeResponseLease() {
  const started = performance.now();
  const wallStarted = Date.now();
  let expires: ViewDeadline | undefined;
  return {
    inspect(headers: Headers) {
      if (!headers.has('X-Canevif-View-Lease-Ms')) return;
      const duration = syncedCopyLeaseDuration(headers, Infinity);
      expires = { deadline: started + duration, wallDeadline: wallStarted + duration };
    },
    get expires() { return expires; },
  };
}

function SyncedTableContents({ boardId, accountId, objectId, projectionDeadline, projectionWallDeadline, canAdjustHere, privateRound,
  draftScope, request, refreshProjection }: Props) {
  const [snapshot, setTable] = useState<TableSnapshot>();
  const [unavailable, setUnavailable] = useState(false);
  const [editingGeneration, setEditingGeneration] = useState<number>();
  const [refreshing, setRefreshing] = useState(false);
  const [savingPresentation, setSavingPresentation] = useState(false);
  const [presentationStatus, setPresentationStatus] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [blockedScope, setBlockedScope] = useState<string>();
  const [notice, setNotice] = useState<TableNotice>();
  const read = useRef<AbortController | undefined>(undefined);
  const write = useRef<AbortController | undefined>(undefined);
  const lease = useRef({ deadline: projectionDeadline, wallDeadline: projectionWallDeadline });
  const gridRegion = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const endpoint = `/boards/${encodeURIComponent(boardId)}/synced-copies/${encodeURIComponent(objectId)}`;
  const path = endpoint + '?view=table';
  const table = snapshot && (!snapshot.expires || freshProjection(snapshot.expires)) ? snapshot.table : undefined;
  const adjustable = table?.adjustable === true && canAdjustHere;
  const canEdit = adjustable && !!draftScope && draftScope !== blockedScope;
  const editActive = canEdit && table?.columnFields.generation === editingGeneration;

  useLayoutEffect(() => {
    lease.current = { deadline: projectionDeadline, wallDeadline: projectionWallDeadline };
  }, [projectionDeadline, projectionWallDeadline]);

  useLayoutEffect(() => {
    if (!snapshot?.expires) return;
    const remaining = Math.min(snapshot.expires.deadline - performance.now(), snapshot.expires.wallDeadline - Date.now());
    const expiration = window.setTimeout(() => {
      write.current?.abort();
      setTable(undefined);
      setEditingGeneration(undefined);
      setUnavailable(true);
    }, Math.max(0, Math.ceil(remaining)));
    return () => window.clearTimeout(expiration);
  }, [snapshot?.expires]);

  useLayoutEffect(() => {
    setEditingGeneration(undefined);
    setSavingPresentation(false);
    setPresentationStatus('');
    if (draftScope) setNotice(current => current?.rejectedScope && current.rejectedScope !== draftScope ? undefined : current);
    return () => {
      write.current?.abort();
      write.current = undefined;
    };
  }, [path, accountId, draftScope, request]);

  useLayoutEffect(() => {
    if (write.current) return;
    const controller = new AbortController();
    read.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4_000)]);
    const responseLease = observeResponseLease();
    void request<{ table: TableView }>(path, 'GET', undefined, signal, { 'X-Canevif-Account': accountId, 'X-Canevif-Table-Relations': '1', 'X-Canevif-Table-Presentation': '1',
    }, responseLease.inspect).then(value => {
      if (controller.signal.aborted) return;
      signal.throwIfAborted();
      if (!freshProjection(lease.current) || (responseLease.expires && !freshProjection(responseLease.expires))) {
        setTable(undefined);
        setEditingGeneration(undefined);
        return;
      }
      const next = readTable(value.table);
      setTable({ table: next, expires: responseLease.expires });
      setUnavailable(false);
      setRefreshing(false);
      if (!next.adjustable) setEditingGeneration(undefined);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setTable(undefined);
      setEditingGeneration(undefined);
      setUnavailable(true);
    });
    return () => controller.abort();
  }, [accountId, draftScope, path, projectionDeadline, projectionWallDeadline, refresh, request]);

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (editActive) {
      (gridRegion.current?.querySelector<HTMLTextAreaElement>('.table-editor-grid textarea')
        ?? gridRegion.current?.querySelector<HTMLButtonElement>('.table-editor-mode button[aria-pressed="true"]'))?.focus();
    } else editButton.current?.focus();
  }, [editActive]);

  function changeMode(mode: boolean) {
    moveFocus.current = true;
    setNotice(undefined);
    setEditingGeneration(mode ? table?.columnFields.generation : undefined);
  }

  function canStageEdit() {
    return editActive && !refreshing && !write.current && freshProjection(lease.current)
      && (!snapshot?.expires || freshProjection(snapshot.expires));
  }

  const save: ComponentProps<typeof TableEditor>['onSave'] = (text, expectedText, completion, fieldChange) => {
    if (!draftScope || !table || !canStageEdit()) return false;
    const expectedTableFields = fieldChange?.expected ?? table.columnFields;
    const { columnFields } = table;
    if (expectedText !== table.text || !sameTableFieldState(expectedTableFields, columnFields)
      || fieldChange && (!sameTableFieldState({ generation: fieldChange.expected.generation, fields: fieldChange.fields,
        rowLayout: fieldChange.rowLayout ?? undefined }, columnFields))) return false;
    const held = heldWriting(text);
    if (held) { completion.reject(held); return true; }
    const controller = new AbortController();
    write.current = controller;
    read.current?.abort();
    setNotice(undefined);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const input = { id: crypto.randomUUID(), draftScope, expectedText, expectedTableFields, text };
    const responseLease = observeResponseLease();
    void request<{ table: TableView; revision: number }>(path, 'PATCH', input, signal,
      { 'X-Canevif-Account': accountId, ...(privateRound() && { 'X-Canevif-Private-Round': '1' }) }, responseLease.inspect).then(value => {
      if (controller.signal.aborted) return;
      signal.throwIfAborted();
      if (!freshProjection(lease.current) || (responseLease.expires && !freshProjection(responseLease.expires))) {
        setTable(undefined);
        setEditingGeneration(undefined);
        return;
      }
      const next = readTable(value.table);
      if (!Number.isSafeInteger(value.revision) || value.revision < 0 || next.text !== text) {
        throw new Error(t('Réponse d’enregistrement inattendue.'));
      }
      savedWriting(text);
      setTable({ table: { ...next, savedPresentation: next.adjustable &&
        next.columnFields.generation === table.columnFields.generation ? table.savedPresentation : undefined }, expires: responseLease.expires });
      if (!next.adjustable) setEditingGeneration(undefined);
      completion.accept();
      refreshProjection();
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      const { status, details } = failure as { status?: number; details?: { code?: string } } ?? {};
      const code = details?.code;
      setRefreshing(true);
      if (status === 401 || status === 403 || status === 404 || code === 'object_locked') {
        setEditingGeneration(undefined);
        if (status === 401 || status === 404 || code === 'synced_copy_account_changed' || code === 'organization_sso_required') setTable(undefined);
        if (writeScopeRejected(status, code)) setBlockedScope(draftScope);
        const message = code === 'organization_sso_required' ? t('Vérifiez votre identité d’organisation.')
          : code === 'write_scope_changed' ? t('Rouvrez le tableau pour rétablir les droits d’édition.')
          : status === 401 || code === 'synced_copy_account_changed' ? t('Reconnectez-vous pour modifier la grille.')
          : status === 404 ? t('La grille d’origine est indisponible.')
          : code === 'object_locked' ? t('La grille ou sa copie est verrouillée.')
          : t('Les droits d’édition de la grille ont changé.');
        setNotice({ message, rejectedScope: code === 'write_scope_changed' ? draftScope : undefined });
        completion.reject();
        refreshProjection();
      } else if (status === 409) {
        completion.reject(code === 'text_private_workshop' && failure instanceof Error ? failure.message : t('L’original a changé. Les cellules vont être actualisées.'));
      } else if (status === 400) {
        completion.reject(failure instanceof Error ? failure.message : t('Vérifiez les cellules saisies.'));
      } else {
        completion.reject(t('Enregistrement non confirmé. Les cellules vont être actualisées.'));
      }
    }).finally(() => {
      if (write.current !== controller) return;
      write.current = undefined;
      setRefresh(current => current + 1);
    });
    return true;
  };

  async function saveLayout(presentation: TableViewPresentation<string> | null) {
    const current = table?.savedPresentation;
    if (!current?.writable || !canEdit || !draftScope || editActive || refreshing || write.current || !freshProjection(lease.current)
        || (snapshot?.expires && !freshProjection(snapshot.expires))) return;
    const controller = new AbortController();
    write.current = controller;
    read.current?.abort();
    setNotice(undefined);
    setPresentationStatus('');
    setSavingPresentation(true);
    const { copyGeneration, sourceGeneration, tag: expectedTag } = current;
    const responseLease = observeResponseLease();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    try {
      const { savedPresentation } = await request<{ savedPresentation: SyncedTablePresentation }>(endpoint + '?view=table-presentation',
        'PUT', { draftScope, copyGeneration, sourceGeneration, expectedTag, presentation }, signal,
        { 'X-Canevif-Account': accountId }, responseLease.inspect);
      signal.throwIfAborted();
      if (!freshProjection(lease.current) || (snapshot?.expires && !freshProjection(snapshot.expires))
          || (responseLease.expires && !freshProjection(responseLease.expires))) {
        setTable(undefined);
        return;
      }
      const next = readPresentation(savedPresentation, sourceGeneration);
      if (!next || next.copyGeneration !== copyGeneration || !next.writable) throw new Error(t('Disposition non confirmée.'));
      setTable(prior => prior?.table.savedPresentation === current
        ? { ...prior, table: { ...prior.table, savedPresentation: next } } : prior);
      setPresentationStatus(t('Disposition enregistrée pour cette copie.'));
    } catch (failure) {
      if (controller.signal.aborted) return;
      const { status, details } = failure as { status?: number; details?: { code?: string } } ?? {};
      const code = details?.code;
      if (status === 401 || status === 403 || status === 404) {
        if (writeScopeRejected(status, code)) setBlockedScope(draftScope);
        if (status !== 403 || code !== 'write_scope_changed') setTable(undefined);
        refreshProjection();
      }
      setNotice({
        message: failure instanceof Error ? failure.message : t('Disposition non confirmée.'),
        rejectedScope: code === 'write_scope_changed' ? draftScope : undefined,
      });
    } finally {
      if (write.current === controller) {
        write.current = undefined;
        setSavingPresentation(false);
        setRefresh(value => value + 1);
      }
    }
  }

  return <>
    {notice?.message && <p className="form-error" role="alert">{notice.message}</p>}
    {table && presentationStatus && <p className="field-hint" role="status">{presentationStatus}</p>}
    {table ? <div ref={gridRegion}>
      {canEdit && !editActive && <button ref={editButton} className="button button-secondary" type="button" disabled={refreshing || savingPresentation}
        onClick={() => changeMode(true)}>{t('Modifier les cellules')}</button>}
      {editActive && <p className="field-hint">{t('Les modifications sont enregistrées sur le tableau d’origine.')}</p>}
      <TableEditor key={JSON.stringify([adjustable, table.columnFields.generation])} text={table.text ?? undefined} columnFields={table.columnFields}
        canEdit={editActive} canReplicateContent={false}
        linkedView={{ adjustable, refreshing, canStageEdit, finishEditing: () => changeMode(false), savedPresentation: table.savedPresentation,
          savePresentation: table.savedPresentation?.writable && canEdit ? saveLayout : undefined, savingPresentation }} onSave={save}/>
    </div> : <p className="field-hint" role="status">
      {unavailable ? t('Grille synchronisée indisponible.') : t('Chargement des cellules…')}
    </p>}
  </>;
}

export default function SyncedTableReader(props: Props) {
  const [open, setOpen] = useState(false);
  return <details className="table-editor-columns" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('Lire la grille synchronisée')}</summary>
    {open && <div className="table-editor-column-settings">
      <p>{t('Les cellules et les types viennent du tableau d’origine.')}</p>
      <SyncedTableContents key={JSON.stringify([props.boardId, props.accountId, props.objectId])} {...props}/>
    </div>}
  </details>;
}
