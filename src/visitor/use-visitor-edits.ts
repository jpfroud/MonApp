import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { isGridArea } from '../grid-area';
import type { BoardObject, CanvasProps, CanvasRichTextResult } from '../model';
import { nextStickyX } from '../sticky-appearance';
import type { VisitorLiveConnection } from '../use-visitor-live';
import { visitorRequest, VisitorRequestError, type VisitorSnapshot } from '../visitor-board-api';
import { editedObject, projectVisitorEdits, visitorEditLimit, visitorEditOperations, visitorRefusal, type VisitorEdit,
  type VisitorEditReceipt, type VisitorHistoryHeads, type VisitorScene } from './edits';
import { visitorView } from './scene';

type EntryKind = 'edit' | 'undo' | 'redo';
interface Entry {
  id: string;
  kind: EntryKind;
  scope: string;
  edits: VisitorEdit[];
  /** Recalcule le geste sur la version que le serveur vient de donner ; un texte explique pourquoi il n’a plus de sens. */
  rebase?: (objects: readonly BoardObject[]) => VisitorEdit[] | string;
  /** Texte à rendre à l’invité si le geste est refusé. */
  draft?: string;
  /** Figée au premier envoi : une reprise après une réponse perdue renvoie exactement la même demande. */
  request?: object;
  receipt?: VisitorEditReceipt;
  /** Appelée quand le serveur a enregistré le geste. */
  accept?: () => void;
  attempts: number;
  rereads: number;
  settle?: (result: CanvasRichTextResult) => void;
}
interface Runtime {
  entries: Entry[];
  sending?: { entry: Entry; controller: AbortController };
  /** Une lecture postérieure à ce rang est attendue avant le prochain envoi. */
  waitForRead?: number;
  retryTimer?: number;
  receiptHeads?: { revision: number; heads: VisitorHistoryHeads };
}
type Notice = { text: string; retry?: boolean } | undefined;

const timeoutMs = 8_000;
const automaticRetries = 3;
const noFormats: ReadonlyMap<string, BoardLabelTextFormat> = new Map();
const emptyScene: VisitorScene = { objects: [], formats: noFormats };
const accessCodes = new Set(['visitor_access_unavailable', 'visitor_read_only']);

const newerThan = (entry: Entry, revision: number) => !entry.receipt || entry.receipt.revision > revision;
const lostAccess = (error: VisitorRequestError) => error.status === 401 || error.status === 410 || accessCodes.has(error.code ?? '');
/** Un texte refusé n’est jamais réécrit de force : il revient à l’invité. */
const writesText = (edit: VisitorEdit) => edit.kind === 'text' || edit.kind === 'update' && edit.patch.text !== undefined;
const temporary = (error: unknown) => !(error instanceof VisitorRequestError) || error.status === 429 || error.status >= 500;

/**
 * File des gestes d’un invité : affichés tout de suite, envoyés l’un après l’autre, confirmés par le serveur.
 * Un envoi dont la réponse s’est perdue est rejoué sous le même identifiant ; un refus rend sa version au tableau.
 */
export function useVisitorEdits({ snapshot, reads, connection, refresh, confirmed, closeVisit, fit }: {
  snapshot: VisitorSnapshot | null;
  /** Rang de la dernière lecture appliquée, même quand la révision n’a pas bougé. */
  reads: number;
  connection: VisitorLiveConnection | null;
  refresh: (full?: boolean) => unknown;
  /** Une écriture confirmée doit bientôt paraître dans le flux en direct. */
  confirmed: (revision: number) => void;
  closeVisit: () => void;
  /** Ajuste un geste avant son envoi, par exemple la hauteur d’un texte à son contenu. */
  fit?: (edits: readonly VisitorEdit[], scene: VisitorScene) => VisitorEdit[];
}) {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<Notice>();
  const [drafts, setDrafts] = useState<string[]>([]);
  const runtime = useRef<Runtime>({ entries: [] });
  const live = useRef({ snapshot, reads, connection, refresh, confirmed, closeVisit, fit });
  const drainRef = useRef<() => void>(() => undefined);
  const publish = useCallback(() => setVersion(value => value + 1), []);
  const permission = snapshot?.contribution?.edits;
  const scope = permission?.writable && connection?.writable && connection.linkId === snapshot?.linkId ? connection.scope : null;

  const server = useMemo<VisitorScene>(() => snapshot ? { objects: snapshot.objects,
    formats: new Map(snapshot.textFormats?.map(({ objectId, format }) => [objectId, format])) } : emptyScene, [snapshot]);
  const scene = useMemo(() => {
    void version;
    return projectVisitorEdits(server, runtime.current.entries.filter(entry => newerThan(entry, snapshot?.revision ?? 0)).flatMap(({ edits }) => edits));
  }, [server, snapshot?.revision, version]);
  const linkedTexts = useMemo(() => new Set(permission?.linkedTexts), [permission?.linkedTexts]);
  const editable = useMemo(() => {
    void version;
    const ids = new Set(permission?.objects.map(([id]) => id));
    for (const { edits } of runtime.current.entries) for (const edit of edits) if (edit.kind === 'create') ids.add(edit.object.id);
    return ids;
  }, [permission, version]);

  /** Dernière version connue : la lecture du tableau, complétée par les reçus qu’elle ne contient pas encore. */
  const known = useCallback(() => {
    const board = live.current.snapshot;
    const confirmed = runtime.current.entries.filter(entry => entry.receipt && newerThan(entry, board?.revision ?? 0));
    const base = board ? projectVisitorEdits({ objects: board.objects, formats: noFormats }, confirmed.flatMap(({ edits }) => edits)) : emptyScene;
    const ids = new Map<string, number>(board?.contribution?.edits?.objects);
    for (const { receipt } of confirmed) for (const [id, createdRevision] of receipt?.objects ?? []) ids.set(id, createdRevision);
    return { base, ids };
  }, []);

  const heads = useCallback((): VisitorHistoryHeads => {
    const board = live.current.snapshot;
    const receipt = runtime.current.receiptHeads;
    return receipt && receipt.revision > (board?.revision ?? 0) ? receipt.heads
      : board?.contribution?.edits?.history ?? { undo: null, redo: null };
  }, []);

  const keepDrafts = useCallback((entries: readonly Entry[]) => {
    const texts = entries.flatMap(({ edits, draft, rebase }) => draft !== undefined ? [draft] : rebase ? [] : edits.flatMap(edit => {
      const text = edit.kind === 'text' ? edit.after.text : edit.kind === 'create' ? edit.object.text
        : edit.kind === 'update' ? edit.patch.text : undefined;
      return text ? [text] : [];
    })).filter(text => text.trim());
    if (texts.length) setDrafts(current => [...current, ...texts.filter(text => !current.includes(text))].slice(-20));
  }, []);

  /** Retire un geste refusé et ceux qui dépendaient d’un objet qu’il devait créer. */
  const discard = useCallback((refused: Entry, result: CanvasRichTextResult) => {
    const state = runtime.current;
    const missing = new Set(refused.edits.flatMap(edit => edit.kind === 'create' ? [edit.object.id] : []));
    const dropped = state.entries.filter(entry => entry === refused
      || !entry.receipt && entry.edits.some(edit => edit.kind !== 'create' && missing.has(edit.objectId)));
    state.entries = state.entries.filter(entry => !dropped.includes(entry));
    for (const entry of dropped) entry.settle?.(entry === refused ? result : false);
    keepDrafts(dropped.filter(entry => !entry.settle));
    publish();
  }, [keepDrafts, publish]);

  const drain = useCallback(async () => {
    const state = runtime.current;
    const { snapshot: board, connection: peer } = live.current;
    if (state.sending || state.retryTimer !== undefined || !board || !peer) return;
    if (state.waitForRead !== undefined && live.current.reads < state.waitForRead) return;
    state.waitForRead = undefined;
    const entry = state.entries.find(({ receipt }) => !receipt);
    // Le résultat d’une annulation n’est connu qu’à la lecture suivante.
    if (!entry || state.entries.some(({ kind, receipt }) => kind !== 'edit' && receipt && receipt.revision > board.revision)) return;
    if (entry.scope !== peer.scope) return discard(entry, 'conflict');
    if (!entry.request) {
      if (entry.kind === 'edit') {
        const { base, ids } = known();
        const rebased = entry.rebase?.(visitorView(base.objects, ids)) ?? entry.edits;
        if (typeof rebased === 'string') {
          discard(entry, 'conflict');
          setNotice({ text: rebased });
          return drainRef.current();
        }
        if (!rebased.length) {
          // Quelqu’un a déjà obtenu le résultat demandé : il n’y a rien à enregistrer.
          state.entries = state.entries.filter(item => item !== entry);
          entry.settle?.(true);
          publish();
          return drainRef.current();
        }
        entry.edits = rebased;
        const built = visitorEditOperations(entry.edits, base, ids);
        if ('unavailable' in built) {
          discard(entry, 'conflict');
          setNotice({ text: visitorRefusal('visitor_edit_protected') });
          return drainRef.current();
        }
        entry.request = { id: entry.id, kind: 'edit', operations: built.operations };
      } else {
        const target = heads()[entry.kind];
        if (!target) {
          discard(entry, false);
          return drainRef.current();
        }
        entry.request = { id: entry.id, kind: entry.kind, edit: true, targetOperationId: target };
      }
    }
    const controller = new AbortController();
    const deadline = window.setTimeout(() => controller.abort(), timeoutMs);
    state.sending = { entry, controller };
    try {
      const receipt = await visitorRequest<VisitorEditReceipt>('/notes', 'POST', entry.request, controller.signal, board.linkId, entry.scope);
      if (!state.entries.includes(entry)) return;
      entry.receipt = receipt;
      entry.accept?.();
      state.receiptHeads = { revision: receipt.revision, heads: receipt.history };
      entry.settle?.(true);
      entry.settle = undefined;
      setNotice(current => current?.retry ? undefined : current);
      if (receipt.revision <= (live.current.snapshot?.revision ?? 0)) state.entries = state.entries.filter(item => item !== entry);
      live.current.confirmed(receipt.revision);
      publish();
    } catch (error) {
      if (!state.entries.includes(entry)) return;
      if (temporary(error)) {
        entry.attempts++;
        const wait = error instanceof VisitorRequestError && error.retryAt ? Math.max(0, error.retryAt - Date.now()) : 1000 * 2 ** (entry.attempts - 1);
        setNotice({ text: 'Connexion interrompue. Votre dernière modification attend d’être enregistrée.', retry: true });
        const resume = () => { state.retryTimer = undefined; drainRef.current(); };
        // Après quelques essais, la reprise attend le bouton, le réseau ou une nouvelle liaison en direct.
        state.retryTimer = window.setTimeout(resume, entry.attempts > automaticRetries ? 60_000 : wait);
        return;
      }
      if (!(error instanceof VisitorRequestError)) throw error;
      if (lostAccess(error)) {
        if (error.code === 'visitor_read_only') return live.current.refresh(true);
        return live.current.closeVisit();
      }
      if (error.code === 'visitor_edit_changed' && entry.rereads < 2 && (entry.rebase || !entry.edits.some(writesText))) {
        // Quelqu’un a écrit au même instant : relire, puis reposer le geste sur la version actuelle.
        entry.rereads++;
        entry.request = undefined;
        state.waitForRead = live.current.reads + 1;
        live.current.refresh(true);
        return;
      }
      const conflict = error.code === 'visitor_edit_changed' || error.code === 'object_replaced' || error.status === 404;
      setNotice({ text: visitorRefusal(error.code) });
      discard(entry, conflict ? 'conflict' : false);
      state.waitForRead = live.current.reads + 1;
      live.current.refresh(true);
    } finally {
      window.clearTimeout(deadline);
      if (state.sending?.entry === entry) state.sending = undefined;
      if (state.waitForRead === undefined) drainRef.current();
    }
  }, [discard, heads, known, publish]);

  useLayoutEffect(() => {
    live.current = { snapshot, reads, connection, refresh, confirmed, closeVisit, fit };
    drainRef.current = () => { void drain(); };
  });

  useEffect(() => {
    const state = runtime.current;
    const settled = state.entries.filter(entry => !newerThan(entry, snapshot?.revision ?? 0));
    if (settled.length) {
      state.entries = state.entries.filter(entry => !settled.includes(entry));
      publish();
    }
    drainRef.current();
  }, [snapshot, reads, publish]);

  const epoch = connection?.epoch;
  const currentScope = connection?.scope;
  const linkId = snapshot?.linkId;
  const resume = useCallback(() => {
    const state = runtime.current;
    if (state.retryTimer !== undefined) window.clearTimeout(state.retryTimer);
    state.retryTimer = undefined;
    drainRef.current();
  }, []);
  useEffect(() => {
    if (!epoch) return;
    const state = runtime.current;
    const foreign = state.entries.filter(entry => entry.scope !== currentScope);
    if (foreign.length) {
      if (state.sending && foreign.includes(state.sending.entry)) state.sending.controller.abort();
      state.entries = state.entries.filter(entry => !foreign.includes(entry));
      for (const entry of foreign) entry.settle?.('conflict');
      keepDrafts(foreign);
      publish();
    }
    resume();
  }, [currentScope, epoch, keepDrafts, publish, resume]);
  useEffect(() => {
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [resume]);
  // La visite se ferme : rien ne part plus, mais aucun texte écrit ne disparaît.
  useEffect(() => {
    if (linkId) return;
    const state = runtime.current;
    if (state.retryTimer !== undefined) window.clearTimeout(state.retryTimer);
    state.sending?.controller.abort();
    const waiting = state.entries.filter(({ receipt }) => !receipt);
    runtime.current = { entries: [] };
    for (const entry of waiting) entry.settle?.(false);
    keepDrafts(waiting);
    if (state.entries.length) publish();
  }, [keepDrafts, linkId, publish]);

  const sceneRef = useRef(scene);
  useLayoutEffect(() => { sceneRef.current = scene; });
  const enqueue = useCallback((kind: EntryKind, edits: VisitorEdit[], extra: Pick<Entry, 'settle' | 'rebase' | 'draft' | 'accept'> = {}) => {
    const { snapshot: board, connection: peer } = live.current;
    if (!board?.contribution?.edits?.writable || !peer?.writable || peer.linkId !== board.linkId) return false;
    runtime.current.entries.push({ id: crypto.randomUUID(), kind, scope: peer.scope,
      edits: live.current.fit?.(edits, sceneRef.current) ?? edits, attempts: 0, rereads: 0, ...extra });
    setNotice(current => current?.retry ? current : undefined);
    publish();
    drainRef.current();
    return true;
  }, [publish]);

  const submit = useCallback((edits: readonly VisitorEdit[], { whole = false, ...extra }: Pick<Entry, 'rebase' | 'draft' | 'accept'> & { whole?: boolean } = {}) => {
    const texts = new Map(sceneRef.current.objects.map(({ id, text }) => [id, text ?? null]));
    const merged = new Map<string, VisitorEdit>();
    for (const edit of edits) {
      // Un texte ne remplace que celui que l’invité avait sous les yeux.
      merged.set(editedObject(edit), edit.kind === 'update' && edit.patch.text !== undefined && edit.expectedText === undefined && !extra.rebase
        ? { ...edit, expectedText: texts.get(edit.objectId) ?? null } : edit);
    }
    const list = [...merged.values()];
    if (!list.length) return false;
    if ((whole || extra.rebase) && list.length > visitorEditLimit) {
      setNotice({ text: 'Cette sélection contient trop d’objets pour être modifiée d’un seul geste.' });
      return false;
    }
    for (let index = 0; index < list.length; index += visitorEditLimit) {
      if (!enqueue('edit', list.slice(index, index + visitorEditLimit), extra)) return false;
    }
    return true;
  }, [enqueue]);

  const beginRichText = useCallback((objectId: string): NonNullable<CanvasProps['submitRichText']> => {
    const openedIn = live.current.connection?.scope;
    return (target, expectedText, expectedFormat, text, format) => new Promise(resolve => {
      if (target !== objectId || !openedIn || live.current.connection?.scope !== openedIn) return resolve('conflict');
      const edit: VisitorEdit = { kind: 'text', objectId, before: { text: expectedText, format: expectedFormat }, after: { text, format } };
      if (!enqueue('edit', [edit], { settle: resolve })) resolve(false);
    });
  }, [enqueue]);
  const submitRichText = useCallback<NonNullable<CanvasProps['submitRichText']>>((objectId, ...rest) =>
    beginRichText(objectId)(objectId, ...rest), [beginRichText]);

  const appendSticky = useCallback<NonNullable<CanvasProps['appendSticky']>>((sourceId, savedText, signal) => {
    const { objects } = sceneRef.current;
    const source = objects.find(object => object.id === sourceId);
    if (signal.aborted || source?.type !== 'sticky' || source.locked || (source.text ?? '') !== savedText) return undefined;
    const area = objects.find(object => object.id === source.frameParentId);
    if (isGridArea(area)) return undefined;
    const x = nextStickyX(source, objects);
    const { y, w, h, color, fill, stroke, strokeWidth, shape, textColor, fontWeight, fontStyle, textAlign, fontSize } = source;
    if (objects.some(object => object.locked && isGridArea(object) && object.x < x + w && object.x + object.w > x
      && object.y < y + h && object.y + object.h > y)) return undefined;
    const contained = area && x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h;
    const note: BoardObject = { id: crypto.randomUUID(), type: 'sticky', text: '', x, y, w, h, color, fill, stroke, strokeWidth, shape, textColor, fontWeight, fontStyle,
      textAlign, fontSize, ...(contained && { frameParentId: area.id }) };
    return enqueue('edit', [{ id: crypto.randomUUID(), kind: 'create', object: note }]) ? note : undefined;
  }, [enqueue]);

  const { undo, redo } = heads();
  const waiting = runtime.current.entries.some(({ kind, receipt }) => kind === 'edit' && !receipt);
  return {
    scope, objects: scene.objects, formats: scene.formats, editable, linkedTexts, tools: permission?.tools, appearance: permission?.appearance === true,
    submit, beginRichText, submitRichText, appendSticky,
    canUndo: scope !== null && (waiting || undo !== null), canRedo: scope !== null && !waiting && redo !== null,
    undo: useCallback(() => enqueue('undo', []), [enqueue]), redo: useCallback(() => enqueue('redo', []), [enqueue]),
    saving: runtime.current.entries.some(({ receipt }) => !receipt),
    notice, setNotice, dismissNotice: useCallback(() => setNotice(undefined), []), retry: resume,
    drafts, clearDrafts: useCallback(() => setDrafts([]), []),
    /** Texte que le canevas referme sans pouvoir l’enregistrer. */
    keepDraft: useCallback((text: string) => {
      if (!text.trim()) return;
      setDrafts(current => current.includes(text) ? current : [...current, text].slice(-20));
      setNotice({ text: 'Votre texte n’est pas enregistré. Copiez-le avant de fermer le brouillon.' });
    }, []),
  };
}
export type VisitorEditing = ReturnType<typeof useVisitorEdits>;
