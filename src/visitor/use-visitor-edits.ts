import { withoutHandRoute } from '../drawing-choices';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { projectEditableLabelFormat, type BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { participantTools, type ParticipantToolId } from '../../server/participant-tools.mjs';
import { isGridArea } from '../grid-area';
import type { BoardObject, CanvasProps, CanvasRichTextResult } from '../model';
import { nextStickyPlace } from '../sticky-appearance';
import type { VisitorLiveConnection } from '../use-visitor-live';
import { visitorRequest, VisitorRequestError, type VisitorSnapshot } from '../visitor-board-api';
import { editedObject, projectVisitorEdits, visitorEditLimit, visitorEditOperations, visitorRefusal, type VisitorEdit,
  type VisitorEditReceipt, type VisitorHistoryHeads, type VisitorScene } from './edits';
import { highlightedFormats } from './highlighted-formats';
import { visitorView } from './scene';
import { arrangedFields } from '../../server/arranged-fields.mjs';
import { changedObject } from '../overtaken-step';
import { plural, t } from '../i18n/text.ts';

type EntryKind = 'edit' | 'undo' | 'redo';
interface Entry {
  id: string;
  kind: EntryKind;
  scope: string;
  edits: VisitorEdit[];
  /** Le texte seul, renvoyé sans la taille ni les branches écartées si le serveur les refuse : il passe avant elles. */
  plain?: VisitorEdit[];
  /** Recalcule le geste sur la version que le serveur vient de donner ; un texte explique pourquoi il n’a plus de sens. */
  rebase?: (objects: readonly BoardObject[]) => VisitorEdit[] | string;
  /** Texte à rendre à l’invité si le geste est refusé. */
  draft?: string;
  /** Figée au premier envoi : une reprise après une réponse perdue renvoie exactement la même demande. */
  request?: object;
  /** Ce que l’invité avait sous les yeux, pour un geste qui a dû attendre. */
  seen?: ReadonlyMap<string, { object: BoardObject; format?: BoardLabelTextFormat }>;
  /** Le geste se fait en entier ou pas du tout. */
  whole?: boolean;
  /** Le tableau a été relu depuis l’attente. */
  reread?: true;
  receipt?: VisitorEditReceipt;
  /** Appelée quand le serveur a enregistré le geste. */
  accept?: () => void;
  since: number;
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
type Notice = { text: string } | undefined;

const timeoutMs = 8_000;
/** Une image lourde garde le temps de partir sur un réseau lent, à partir de 16 Ko par seconde. */
const charactersPerMs = 16;
const automaticRetries = 3;
/** Au-delà, le geste a attendu : le tableau se relit avant qu’il parte. */
const heldAfterMs = 1_500;
/** Au-delà, une annulation qui n’a pas répondu n’en laisse plus partir d’autre. */
const quickStepsMs = 1_000;
const noFormats: ReadonlyMap<string, BoardLabelTextFormat> = new Map();
const emptyScene: VisitorScene = { objects: [], formats: noFormats };
const accessCodes = new Set(['visitor_access_unavailable', 'visitor_read_only']);

/** Vrai si ce geste effacerait ce qu’une autre personne a fait depuis ; place, taille et style reviennent au dernier geste, comme pour un membre. Un texte, comparé par le serveur, revient à son auteur. */
function overtaken(edit: Exclude<VisitorEdit, { kind: 'create' }>, seen: { object: BoardObject; format?: BoardLabelTextFormat } | undefined, now: BoardObject | undefined, format: BoardLabelTextFormat | undefined, grid: (id: string) => boolean) {
  if (!seen || !now || edit.kind === 'text') return false;
  // Resté dans sa grille, un post-it change de place quand un voisin part ou arrive : personne ne l’a touché.
  const inGrid = Boolean(now.frameParentId && now.frameParentId === seen.object.frameParentId && grid(now.frameParentId));
  if (edit.kind === 'delete') return changedObject(seen.object, now, inGrid) || JSON.stringify(seen.format ?? null) !== JSON.stringify(format ?? null);
  const fields = Object.keys(edit.patch).filter(field => !arrangedFields.has(field) && !(field === 'text' && edit.expectedText !== undefined));
  const only = (object: BoardObject) => Object.fromEntries([['id', object.id], ...fields.map(field => [field, object[field as keyof BoardObject]])]) as unknown as BoardObject;
  return changedObject(only(seen.object), only(now));
}

/** Annulations et rétablissements qui perdent leur objet si `removed` quitte la file, rejouée dans l’ordre. */
function stepsWithout(entries: readonly Entry[], removed: Entry) {
  const done: Entry[] = [];
  let undone: Entry[] = [];
  let refusedStep = false;
  return new Set(entries.filter(entry => {
    if (entry.kind === 'edit') {
      done.push(entry);
      undone = [];
      refusedStep = false;
      return false;
    }
    // Une annulation refusée le serait encore : celles qui la suivent de près visent le même geste.
    if (entry === removed) refusedStep = true;
    if (refusedStep) return true;
    const target = (entry.kind === 'undo' ? done : undone).pop();
    if (target) (entry.kind === 'undo' ? undone : done).push(target);
    return target === removed;
  }));
}

const newerThan = (entry: Entry, revision: number) => !entry.receipt || entry.receipt.revision > revision;
const lostAccess = (error: VisitorRequestError) => error.status === 401 || error.status === 410 || accessCodes.has(error.code ?? '');
/** Un texte refusé n’est jamais réécrit de force : il revient à l’invité. */
const writesText = (edit: VisitorEdit) => edit.kind === 'text' || edit.kind === 'update' && edit.patch.text !== undefined;
const temporary = (error: unknown) => !(error instanceof VisitorRequestError) || error.status === 429 || error.status >= 500;

/** Un texte qui part avec la taille de son nœud. */
const resizesText = (edit: VisitorEdit) => edit.kind === 'update' && edit.patch.text !== undefined && edit.patch.w !== undefined;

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
  /** Objet d’où vient un brouillon, et le texte qu’il portait. */
  const draftOrigins = useRef(new Map<string, { objectId: string; base: string }>());
  const runtime = useRef<Runtime>({ entries: [] });
  const live = useRef({ snapshot, reads, connection, refresh, confirmed, closeVisit, fit });
  const drainRef = useRef<() => void>(() => undefined);
  /** Objets nés du dernier geste, et ceux qu’une annulation en route est en train de retirer. */
  const born = useRef<string[]>([]);
  const leaving = useRef<ReadonlySet<string>>(new Set());
  /** Le champ ouvert sur le tableau contient un texte pas encore validé. */
  const drafting = useRef(false);
  const publish = useCallback(() => setVersion(value => value + 1), []);
  const permission = snapshot?.contribution?.edits;
  const contributes = permission !== undefined;
  const hidden = snapshot?.contribution?.hiddenTools?.join() ?? '';
  const hiddenTools = useMemo(() => participantTools.filter(tool => hidden.split(',').includes(tool)), [hidden]);
  /** Outils que l’animation laisse aux participants ; aucun pour un lien en lecture seule. */
  const tools = useMemo(() => contributes
    ? Object.fromEntries(participantTools.map(tool => [tool, !hiddenTools.includes(tool)])) as Record<ParticipantToolId, boolean> : undefined, [contributes, hiddenTools]);
  const scope = permission?.writable && connection?.writable && connection.linkId === snapshot?.linkId ? connection.scope : null;

  const server = useMemo<VisitorScene>(() => snapshot ? { objects: snapshot.objects,
    formats: new Map(snapshot.textFormats?.map(({ objectId, format }) => [objectId, format])) } : emptyScene, [snapshot]);
  const scene = useMemo(() => {
    void version;
    return projectVisitorEdits(server, runtime.current.entries.filter(entry => newerThan(entry, snapshot?.revision ?? 0)).flatMap(({ edits }) => edits));
  }, [server, snapshot?.revision, version]);
  /** Formats à dessiner : le surlignage des membres se voit, et suit le texte que l’invité réécrit. Il n’est jamais envoyé. */
  const shownFormats = useMemo(() => highlightedFormats(snapshot, scene), [snapshot, scene]);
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

  /** Retire un geste sans suite, ceux qui dépendaient d’un objet qu’il devait créer et les annulations qui le visaient. */
  const discard = useCallback((refused: Entry, result: CanvasRichTextResult) => {
    const state = runtime.current;
    const missing = new Set(result === true ? [] : refused.edits.flatMap(edit => edit.kind === 'create' ? [edit.object.id] : []));
    const steps = stepsWithout(state.entries, refused);
    const dropped = state.entries.filter(entry => entry === refused || steps.has(entry)
      || !entry.receipt && entry.edits.some(edit => edit.kind !== 'create' && missing.has(edit.objectId)));
    state.entries = state.entries.filter(entry => !dropped.includes(entry));
    for (const entry of dropped) entry.settle?.(entry === refused ? result : false);
    // Le champ encore ouvert garde son texte ; sans la commande de modification, le canevas l’a refermé.
    const open = Boolean(live.current.snapshot?.contribution?.edits);
    if (result !== true) keepDrafts(dropped.filter(entry => !entry.settle || !open));
    publish();
  }, [keepDrafts, publish]);

  const drain = useCallback(async () => {
    const state = runtime.current;
    const { snapshot: board, connection: peer } = live.current;
    // Contribution en pause ou serveur plus ancien : les gestes attendent au lieu d’être refusés un par un.
    if (state.sending || state.retryTimer !== undefined || !board?.contribution?.edits?.writable || !peer?.writable) return;
    if (state.waitForRead !== undefined && live.current.reads < state.waitForRead) return;
    state.waitForRead = undefined;
    const entry = state.entries.find(({ receipt }) => !receipt);
    // Le résultat d’une annulation n’est connu qu’à la lecture suivante.
    if (!entry || state.entries.some(({ kind, receipt }) => kind !== 'edit' && receipt && receipt.revision > board.revision)) return;
    if (entry.scope !== peer.scope) return discard(entry, 'conflict');
    // Le serveur compare chaque changement à ce que l’invité voyait, pas une suppression : elle attend une lecture récente.
    if (entry.seen && !entry.reread && performance.now() - entry.since > heldAfterMs && entry.edits.some(({ kind }) => kind === 'delete')) {
      entry.reread = true;
      state.waitForRead = live.current.reads + 1;
      live.current.refresh(true);
      return;
    }
    // L’objet est toujours là : la demande restée sans réponse n’a rien fait, elle se refait sur le tableau relu.
    if (entry.request && entry.reread && known().base.objects.some(({ id }) => entry.edits.some(edit => edit.kind === 'delete' && edit.objectId === id))) entry.request = undefined;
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
          discard(entry, true);
          return drainRef.current();
        }
        // Resté en attente : ce qu’une autre personne a changé depuis est gardé, comme pour un membre.
        if (entry.seen && performance.now() - entry.since > heldAfterMs) {
          const { seen } = entry;
          const now = new Map(base.objects.map(object => [object.id, object]));
          const kept = rebased.filter(edit => edit.kind !== 'create' && overtaken(edit, seen.get(edit.objectId), now.get(edit.objectId), board.textFormats?.find(({ objectId }) => objectId === edit.objectId)?.format,
            id => isGridArea(now.get(id))));
          // Un geste entier, ou qui se recalcule : en retirer un objet laisserait partir ce qu’il entraînait.
          if (kept.length && (entry.rebase || entry.whole) && kept.length < rebased.length) {
            setNotice({ text: t('Rien n’a été modifié : une partie de la sélection a changé ou a été verrouillée depuis votre geste.') });
            discard(entry, 'conflict');
            return drainRef.current();
          }
          if (kept.length) {
            entry.edits = rebased.filter(edit => !kept.includes(edit));
            entry.plain = undefined;
            setNotice({ text: plural(kept.length, 'Cet objet a changé depuis votre geste : il reste tel quel.', '{count} objets ont changé depuis votre geste : ils restent tels quels.', { count: kept.length }) });
            if (!entry.edits.length) {
              discard(entry, 'conflict');
              return drainRef.current();
            }
            publish();
            return drainRef.current();
          }
        }
        entry.edits = rebased;
        let built = visitorEditOperations(entry.edits, base, ids);
        if ('unavailable' in built && entry.plain) {
          entry.edits = entry.plain;
          entry.plain = undefined;
          built = visitorEditOperations(entry.edits, base, ids);
        }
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
    const deadline = window.setTimeout(() => controller.abort(), timeoutMs + JSON.stringify(entry.request).length / charactersPerMs);
    state.sending = { entry, controller };
    try {
      const receipt = await visitorRequest<VisitorEditReceipt>('/notes', 'POST', entry.request, controller.signal, board.linkId, entry.scope);
      if (!state.entries.includes(entry)) return;
      entry.receipt = receipt;
      entry.accept?.();
      state.receiptHeads = { revision: receipt.revision, heads: receipt.history };
      entry.settle?.(true);
      entry.settle = undefined;
      if (receipt.revision <= (live.current.snapshot?.revision ?? 0)) state.entries = state.entries.filter(item => item !== entry);
      live.current.confirmed(receipt.revision);
      publish();
    } catch (error) {
      if (!state.entries.includes(entry)) return;
      if (temporary(error)) {
        entry.attempts++;
        entry.reread = undefined;
        const wait = error instanceof VisitorRequestError && error.retryAt ? Math.max(0, error.retryAt - Date.now()) : 1000 * 2 ** (entry.attempts - 1);
        const resume = () => { state.retryTimer = undefined; drainRef.current(); };
        // Après quelques essais, la reprise attend le bouton, le réseau ou une nouvelle liaison en direct.
        state.retryTimer = window.setTimeout(resume, entry.attempts > automaticRetries ? 60_000 : wait);
        publish();
        return;
      }
      if (!(error instanceof VisitorRequestError)) throw error;
      if (lostAccess(error)) {
        if (error.code === 'visitor_read_only') {
          // Le droit du lien vient de changer : le geste attend la relecture, puis revient à l’invité.
          state.waitForRead = live.current.reads + 1;
          live.current.refresh(true);
          return;
        }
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
      if (entry.plain) {
        entry.edits = entry.plain;
        entry.plain = undefined;
        entry.request = undefined;
        state.waitForRead = live.current.reads + 1;
        publish();
        live.current.refresh(true);
        return;
      }
      const conflict = error.code === 'visitor_edit_changed' || error.code === 'object_replaced' || error.status === 404;
      setNotice({ text: visitorRefusal(error.code, entry.kind !== 'edit') });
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
  }, [snapshot, reads, connection, publish]);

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
    drafting.current = false;
    for (const entry of waiting) entry.settle?.(false);
    keepDrafts(waiting);
    if (state.entries.length) publish();
  }, [keepDrafts, linkId, publish]);

  // Quitter la page perdrait un geste en attente ou un texte à copier : le navigateur demande d’abord.
  const holdsDraft = drafts.length > 0;
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!holdsDraft && !drafting.current && !runtime.current.entries.some(({ receipt }) => !receipt)) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [holdsDraft]);

  const sceneRef = useRef(scene);
  const editableRef = useRef(editable);
  useLayoutEffect(() => { sceneRef.current = scene; editableRef.current = editable; });
  const enqueue = useCallback((kind: EntryKind, edits: VisitorEdit[], extra: Pick<Entry, 'settle' | 'rebase' | 'draft' | 'accept' | 'whole'> = {}) => {
    const { snapshot: board, connection: peer } = live.current;
    if (!board?.contribution?.edits?.writable || !peer?.writable || peer.linkId !== board.linkId) return false;
    const { objects, formats } = sceneRef.current;
    if (!board.contribution.handRoutes) edits = edits.map(withoutHandRoute);
    const fitted = live.current.fit?.(edits, { objects: visitorView(objects, editableRef.current), formats }) ?? edits;
    if (kind === 'undo') {
      const underWay = runtime.current.entries.some(entry => entry.kind === 'undo');
      leaving.current = new Set([...underWay ? leaving.current : [], ...born.current]);
    }
    born.current = kind === 'edit' ? fitted.flatMap(edit => edit.kind === 'create' ? [edit.object.id] : []) : [];
    const shown = new Map(kind === 'edit' ? objects.map(object => [object.id, object]) : []);
    const seen = new Map(fitted.flatMap(edit => {
      const object = edit.kind === 'create' ? undefined : shown.get(edit.objectId);
      return object ? [[object.id, { object, format: formats.get(object.id) }] as const] : [];
    }));
    runtime.current.entries.push({ id: crypto.randomUUID(), kind, scope: peer.scope, ...(seen.size && { seen }),
      edits: fitted, ...(fitted.length && resizesText(fitted[0]) && !resizesText(edits[0]) && { plain: edits }), since: performance.now(), attempts: 0, rereads: 0, ...extra });
    setNotice(undefined);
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
      setNotice({ text: t('Cette sélection contient trop d’objets pour être modifiée d’un seul geste.') });
      return false;
    }
    for (let index = 0; index < list.length; index += visitorEditLimit) {
      if (!enqueue('edit', list.slice(index, index + visitorEditLimit), { ...extra, whole })) return false;
    }
    return true;
  }, [enqueue]);

  const beginRichText = useCallback((objectId: string): NonNullable<CanvasProps['submitRichText']> => {
    const openedIn = live.current.connection?.scope;
    return (target, expectedText, expectedFormat, text, format) => new Promise(resolve => {
      if (target !== objectId || !openedIn || live.current.connection?.scope !== openedIn) return resolve('conflict');
      const edit: VisitorEdit = { kind: 'text', objectId, before: { text: expectedText, format: projectEditableLabelFormat(expectedFormat) },
        after: { text, format: projectEditableLabelFormat(format) } };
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
    const { x, y } = nextStickyPlace(source, objects, area);
    const { w, h, color, fill, stroke, strokeWidth, shape, textColor, fontWeight, fontStyle, textAlign, fontSize } = source;
    if (objects.some(object => object.locked && isGridArea(object) && object.x < x + w && object.x + object.w > x
      && object.y < y + h && object.y + object.h > y)) return undefined;
    const contained = area && x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h;
    const note: BoardObject = { id: crypto.randomUUID(), type: 'sticky', text: '', x, y, w, h, color, fill, stroke, strokeWidth, shape, textColor, fontWeight, fontStyle,
      textAlign, fontSize, ...(contained && { frameParentId: area.id }) };
    return enqueue('edit', [{ id: crypto.randomUUID(), kind: 'create', object: note }]) ? note : undefined;
  }, [enqueue]);

  /** Des appuis rapprochés se suivent. Une touche tenue ou un envoi qui tarde n’en ajoutent pas : rien ne s’annule après coup. */
  const step = useCallback((kind: 'undo' | 'redo', repeated: boolean) => {
    const { entries } = runtime.current;
    const first = entries.find(entry => entry.kind !== 'edit');
    if (entries.some(({ attempts }) => attempts > 0) || first && (repeated || performance.now() - first.since > quickStepsMs)) {
      if (!repeated) setNotice({ text: t('Une étape précédente s’enregistre encore. Réessayez dans un instant.') });
      return false;
    }
    return enqueue(kind, []);
  }, [enqueue]);
  /** Renonce au geste qui ne passe pas, pour laisser partir les suivants. */
  const abandon = useCallback(() => {
    const state = runtime.current;
    const blocked = state.entries.find(({ receipt }) => !receipt);
    if (!blocked) return;
    state.sending?.controller.abort();
    discard(blocked, false);
    // Il a pu arriver au serveur sans que sa réponse revienne : la relecture montre ce qu’il en est.
    state.waitForRead = live.current.reads + 1;
    live.current.refresh(true);
    resume();
  }, [discard, resume]);

  const dropDraft = useCallback((text: string) => {
    draftOrigins.current.delete(text);
    setDrafts(current => current.filter(draft => draft !== text));
  }, []);
  /** L’objet du brouillon, tant qu’il porte encore le texte d’avant la coupure : y remettre le brouillon n’efface le travail de personne. */
  const draftTarget = (text: string) => {
    const origin = draftOrigins.current.get(text);
    if (!origin || scope === null || !editable.has(origin.objectId) || linkedTexts.has(origin.objectId) || shownFormats.has(origin.objectId)) return;
    return scene.objects.find(object => object.id === origin.objectId && !object.locked && (object.type === 'sticky' || object.type === 'text')
      && (object.text ?? '') === origin.base);
  };
  const restoreDraft = (text: string) => {
    const target = draftTarget(text);
    if (target && submit([{ id: crypto.randomUUID(), kind: 'update', objectId: target.id, patch: { text }, expectedText: target.text ?? null }])) dropDraft(text);
  };

  const { undo, redo } = heads();
  const waiting = runtime.current.entries.some(({ kind, receipt }) => kind === 'edit' && !receipt);
  const blocked = runtime.current.entries.find(({ receipt }) => !receipt);
  return {
    /** L’écriture n’est arrêtée que par une coupure de la liaison, qui se rétablit seule. */
    returns: permission?.writable === true && !connection,
    scope, objects: scene.objects, formats: scene.formats, shownFormats, editable, linkedTexts, tools, hiddenTools, appearance: permission?.appearance === true, looks: snapshot?.contribution?.drawingChoices === true, shapes: snapshot?.contribution?.handRoutes === true, canvasBounds: permission?.canvasBounds,
    submit, beginRichText, submitRichText, appendSticky,
    canUndo: scope !== null && (waiting || undo !== null), canRedo: scope !== null && !waiting && redo !== null,
    /** Le tableau affiché ne contient pas encore un geste ou le résultat d’une annulation, même si le serveur les a reçus. */
    settling: runtime.current.entries.length > 0,
    /** Une annulation en route va retirer cet objet, encore affiché : il ne reçoit plus la frappe. */
    awaitsRemoval: (id: string) => leaving.current.has(id) && runtime.current.entries.some(({ kind }) => kind === 'undo'),
    undo: useCallback((repeated?: unknown) => step('undo', repeated === true), [step]), redo: useCallback((repeated?: unknown) => step('redo', repeated === true), [step]),
    /** Un geste n’est pas encore enregistré ; `stalled` : son envoi a échoué, `abandonable` : plusieurs fois. */
    saving: blocked !== undefined, stalled: Boolean(blocked?.attempts), abandonable: (blocked?.attempts ?? 0) > automaticRetries,
    drafting, notice, setNotice, dismissNotice: useCallback(() => setNotice(undefined), []), retry: resume, abandon,
    drafts, dropDraft, canRestoreDraft: (text: string) => draftTarget(text) !== undefined, restoreDraft,
    /** Texte que le canevas referme sans pouvoir l’enregistrer. */
    keepDraft: useCallback((text: string, object?: BoardObject, replaces?: string) => {
      if (!text.trim()) return;
      if (object) draftOrigins.current.set(text, { objectId: object.id, base: object.text ?? '' });
      else draftOrigins.current.delete(text);
      if (replaces !== undefined) draftOrigins.current.delete(replaces);
      setDrafts(current => {
        const others = current.filter(draft => draft !== replaces);
        return others.includes(text) ? others : [...others, text].slice(-20);
      });
      setNotice({ text: t('Votre texte n’est pas enregistré. Copiez-le avant de fermer le brouillon.') });
    }, []),
  };
}
export type VisitorEditing = ReturnType<typeof useVisitorEdits>;
