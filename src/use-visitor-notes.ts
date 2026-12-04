import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNoteGeneration, CanvasNoteObservation } from './Canvas';
import { applyOperation, type BoardObject, type BoardOperation } from './model';
import { VisitorRequestError, visitorRequest, type VisitorSnapshot } from './visitor-board-api';
import type { VisitorLiveConnection } from './use-visitor-live';

type NoteFields = { text: string } | { x: number; y: number };
type Note = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h' | 'color'> & { type: 'sticky'; text: string };
type NoteCommand = { id: string; kind: 'create'; object: Note }
  | { id: string; kind: 'update'; objectId: string; expectedCreatedRevision: number; expected: NoteFields; patch: NoteFields };
type NoteReceipt = { operationId: string; objectId: string; createdRevision: number; revision: number };
type LocalCreation = Exclude<CanvasNoteGeneration, number>;
type PendingNote = {
  operation: Exclude<BoardOperation, { kind: 'delete' }>;
  objectId: string;
  scope: string;
  original?: { values: NoteFields; patch: NoteFields; generation: CanvasNoteGeneration };
  creation?: LocalCreation;
  command?: NoteCommand;
  receipt?: NoteReceipt;
  uncertain?: true;
};

const emptyObjects: BoardObject[] = [];

function projections(snapshot: VisitorSnapshot | null, entries: PendingNote[], resolved: WeakMap<LocalCreation, number>) {
  let objects = snapshot?.objects ?? emptyObjects;
  if (!entries.length) return objects;
  const permissions = new Map(snapshot?.contribution?.notes.map(note => [note.id, note.createdRevision]));
  const local = new Map<string, LocalCreation>();
  for (const entry of entries) {
    if (entry.uncertain) break;
    const current = objects.find(object => object.id === entry.objectId);
    if (entry.creation) {
      if (current) continue;
      local.set(entry.objectId, entry.creation);
    } else if (entry.original && current) {
      const { generation, values } = entry.original;
      const resolvedGeneration = typeof generation === 'number' ? generation : resolved.get(generation);
      const sameIncarnation = resolvedGeneration !== undefined && resolvedGeneration === permissions.get(entry.objectId)
        || generation === local.get(entry.objectId);
      if (!sameIncarnation || Object.entries(values).some(([field, value]) => {
        const key = field as 'text' | 'x' | 'y';
        return (current[key] ?? '') !== value;
      })) continue;
    } else continue;
    objects = applyOperation(objects, entry.operation);
  }
  return objects;
}

function noticeFor(error: VisitorRequestError) {
  if (error.code === 'visitor_private_workshop') return 'La contribution reprend à la fin de l’atelier privé.';
  if (error.code === 'object_locked') return 'Ce post-it est verrouillé.';
  if (error.status === 404 || error.status === 409) return 'Le post-it a changé. Sélectionnez sa version actuelle pour reprendre.';
  return 'Cette modification du post-it a été refusée.';
}

export function useVisitorNotes(snapshot: VisitorSnapshot | null, connection: VisitorLiveConnection | null,
  refresh: () => void, ended: () => void) {
  const [entries, setEntries] = useState<PendingNote[]>([]);
  const [retryable, setRetryable] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const runtime = useRef({ snapshot, connection, entries: [] as PendingNote[], busy: false, blocked: false,
    scope: undefined as string | undefined, controller: new AbortController() });
  const resolvedCreations = useRef(new WeakMap<LocalCreation, number>());
  const objects = useMemo(() => projections(snapshot, entries, resolvedCreations.current), [entries, snapshot]);
  const writable = Boolean(snapshot?.contribution?.writable && connection?.writable);

  function publish() { setEntries([...runtime.current.entries]); }

  function localCreation(id: string) {
    return runtime.current.entries.find(entry => entry.objectId === id && entry.operation.kind === 'create');
  }

  function notePermission(id: string) {
    return runtime.current.snapshot?.contribution?.notes.find(note => note.id === id);
  }

  function canMove(id: string) { return Boolean(localCreation(id) || notePermission(id)); }
  function canEditText(id: string) { return Boolean(localCreation(id) || notePermission(id)?.textEditable); }
  function generation(id: string) { return notePermission(id)?.createdRevision ?? localCreation(id)?.creation; }

  function send(operation: BoardOperation, observed?: CanvasNoteObservation) {
    const state = runtime.current;
    const { snapshot: live, connection: peer } = state;
    if (!live?.contribution?.writable || !peer?.writable || state.blocked) return false;
    if (operation.kind === 'delete') return false;
    const objectId = operation.kind === 'create' ? operation.object.id : operation.objectId;
    const pending: PendingNote = { operation, objectId, scope: peer.scope };
    if (operation.kind === 'create') {
      const { id, type, x, y, w, h, text, color } = operation.object;
      if (type !== 'sticky') return false;
      const object: Note = { id, type, x, y, w, h, text: text ?? '', ...(color && { color }) };
      pending.creation = { operationId: operation.id };
      pending.operation = { ...operation, object };
      pending.command = { id: operation.id, kind: 'create', object };
    } else {
      if (!observed) return false;
      const { generation, position } = observed;
      const patch = operation.patch;
      if (typeof patch.text === 'string' && Object.keys(patch).length === 1 && canEditText(objectId)) {
        pending.original = { generation, values: { text: operation.expectedText ?? '' }, patch: { text: patch.text } };
      } else if (position && typeof patch.x === 'number' && typeof patch.y === 'number' && Object.keys(patch).length === 2 && canMove(objectId)) {
        pending.original = { generation, values: position, patch: { x: patch.x, y: patch.y } };
      } else return false;
    }
    state.entries.push(pending);
    setNotice('');
    publish();
    void drain();
    return true;
  }

  function rejects(entry: PendingNote, error: VisitorRequestError) {
    const state = runtime.current;
    const rejected = state.entries.filter(item => item.objectId === entry.objectId && !item.receipt);
    const text = rejected.slice().reverse().find(item => item.original && 'text' in item.original.patch)?.original?.patch;
    if (text && 'text' in text) setDraft(text.text);
    state.entries = state.entries.filter(item => !rejected.includes(item));
    setNotice(noticeFor(error));
    publish();
    refresh();
  }

  async function drain() {
    const state = runtime.current;
    const { snapshot: live, connection: peer, controller } = state;
    if (state.busy || state.blocked || controller.signal.aborted || !live?.contribution?.writable || !peer?.writable) return;
    const entry = state.entries.find(item => !item.receipt);
    if (!entry || entry.scope !== peer.scope) return;
    if (!entry.command && entry.original) {
      const observedGeneration = entry.original.generation;
      const generation = typeof observedGeneration === 'number' ? observedGeneration : resolvedCreations.current.get(observedGeneration);
      if (generation === undefined) {
        rejects(entry, new VisitorRequestError(404));
        void drain();
        return;
      }
      entry.command = { id: entry.operation.id, kind: 'update', objectId: entry.objectId,
        expectedCreatedRevision: generation, expected: entry.original.values, patch: entry.original.patch };
    }
    if (!entry.command) return;
    state.busy = true;
    try {
      const receipt = await visitorRequest<NoteReceipt>('/notes', 'POST', entry.command,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), live.linkId, entry.scope);
      if (controller.signal.aborted || !state.entries.includes(entry)) return;
      if (receipt.operationId !== entry.operation.id || receipt.objectId !== entry.objectId
        || !Number.isSafeInteger(receipt.revision) || !Number.isSafeInteger(receipt.createdRevision)) throw new Error('Invalid note receipt');
      entry.receipt = receipt;
      delete entry.uncertain;
      if (entry.creation) resolvedCreations.current.set(entry.creation, receipt.createdRevision);
      reconcile();
      publish();
      refresh();
    } catch (error) {
      if (controller.signal.aborted || !state.entries.includes(entry)) return;
      if (error instanceof VisitorRequestError && error.status === 401) {
        controller.abort();
        ended();
      } else if (error instanceof VisitorRequestError && error.status < 500 && error.status !== 429) rejects(entry, error);
      else {
        entry.uncertain = true;
        state.blocked = true;
        setRetryable(true);
        setNotice('La confirmation de la modification est en attente.');
        publish();
        refresh();
      }
    } finally {
      if (runtime.current.controller === controller) {
        state.busy = false;
        if (!controller.signal.aborted) void drain();
      }
    }
  }

  function reconcile() {
    const state = runtime.current;
    const revision = state.snapshot?.revision;
    if (revision !== undefined) state.entries = state.entries.filter(entry => !entry.receipt || entry.receipt.revision > revision);
  }

  const linkId = snapshot?.contribution ? snapshot.linkId : undefined;

  useLayoutEffect(() => {
    const state = runtime.current;
    state.controller = new AbortController();
    return () => {
      state.controller.abort();
      state.entries = [];
      state.scope = undefined;
      state.busy = false;
      state.blocked = false;
    };
  }, [linkId]);

  useLayoutEffect(() => {
    const state = runtime.current;
    state.snapshot = snapshot;
    state.connection = connection;
    const scopeReplaced = Boolean(connection && state.scope && state.scope !== connection.scope);
    if (scopeReplaced) {
      state.controller.abort();
      state.controller = new AbortController();
      state.busy = false;
    }
    if (!linkId || scopeReplaced) {
      state.entries = [];
      state.blocked = false;
      setRetryable(false);
      setNotice('');
      setDraft(null);
    }
    if (connection) state.scope = connection.scope;
    const length = state.entries.length;
    reconcile();
    if (length !== state.entries.length || !state.entries.length && entries.length) publish();
    void drain();
  }, [connection, linkId, snapshot]);

  function retry() {
    runtime.current.blocked = false;
    setRetryable(false);
    setNotice('');
    void drain();
  }

  function preserveDraft(text: string) {
    if (!runtime.current.snapshot?.contribution) return;
    setDraft(text);
    setNotice('Votre texte n’a pas été enregistré.');
  }

  return { objects, writable: writable && !retryable, send, canMove, canEditText, generation, retry, retryable, notice, draft,
    preserveDraft, clearDraft: () => setDraft(null) };
}
