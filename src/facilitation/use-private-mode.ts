import { catchTypedTail } from '../typing/unasked-close.ts';
import { organizationProofMissing } from '../identity-verification-intent';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { refusedWriting } from './carried-text';
import { cutFromPaste, cutPasteNotice } from '../pasted-length';
import { asObject, isWritable } from './private-object';
import type { BoardObject, Point } from '../model';
import { holdsContent, PrivateRequestError, privateNoteLimits, requestPrivateContent, requestPrivateMode, writtenNote, writtenSeries, type PrivateAction, type PrivateNote, type PrivateObject, type PrivateState } from './private-mode-api';
import { t } from '../i18n/text.ts';

/** Image ou tableau dont la page n’a encore que l’empreinte, juste après un rechargement. */
const awaitsContent = (note: PrivateNote) => holdsContent(note) && !note.object?.url && note.object?.text === undefined;
const contentAwaited = t('Ce contenu se charge encore. Réessayez dans un instant.');

/** Post-it et texte s’ouvrent à la saisie dès leur pose, comme sur le tableau. */
export const opensEmpty = (note: PrivateNote) => !note.text && (!note.object || note.object.type === 'text');

type Draft = { note: PrivateNote | null; version: number; dueAt: number };
type Step = { id: string; note: PrivateNote | null };
/** Un geste, avec tout ce qu’il a changé, et le rang du geste du tableau commun qu’il suivait. */
type Gesture = { steps: Step[]; after: number };
const eachStep = (gestures: Gesture[], change: (step: Step) => Step) => gestures.map(gesture => ({ ...gesture, steps: gesture.steps.map(change) }));
type Command = Exclude<PrivateAction, { action: 'save-note' | 'delete-note' }> extends infer Action
  ? Action extends { roundId: string } ? Omit<Action, 'roundId'> : Action : never;

// Le serveur accepte trente écritures par personne toutes les dix secondes.
const writeInterval = 360;
const typingDelay = 700;
const refreshInterval = 3_000;
const historyLimit = 50;
const nothingUnsaved = { texts: [], removals: 0 };
/** Un objet sans texte n’a rien à copier : la page le garde. */
const withoutText = (note: PrivateNote) => Boolean(note.object) && !holdsContent(note) && !note.text.trim() && note.object?.type !== 'text';

/**
 * Mode privé d’un tableau. Les notes restent en dehors de la scène commune : ni l’historique,
 * ni la recherche, ni un export, ni un brouillon gardé par le navigateur ne peuvent les reprendre.
 */
export function usePrivateMode({ boardId, accountId, enabled, active, revision, returnObjects, boardOrder }: {
  boardId: string; accountId: string; enabled: boolean; active: boolean; revision: number;
  /** Images, tableaux et dessins que la manche n’a pas pris : la page les garde, leur auteur décide. */
  returnObjects: (objects: BoardObject[]) => void;
  /** Rang du dernier geste fait sur le tableau commun : un geste privé se range après lui. */
  boardOrder: () => number;
}) {
  const [state, setState] = useState<PrivateState | null>(null);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [selectedId, setSelectedId] = useState<string>();
  const [editingId, setEditingId] = useState<string>();
  const typed = useRef<{ editing?: string; at: number }>({ at: -Infinity });
  if (active) typed.current.editing = editingId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Collage coupé à la limite : dit jusqu’à ce que la personne quitte cette note, sans attendre l’enregistrement qui suit. */
  const [cut, setCut] = useState('');
  const [offline, showOffline] = useState(false);
  /** Textes rendus à leur auteur, et retraits partis trop tard : ils restent affichés jusqu’à ce qu’il les ferme. */
  const [unsaved, setUnsaved] = useState<{ texts: readonly string[]; removals: number }>(nothingUnsaved);
  const order = useRef(boardOrder);
  order.current = boardOrder;
  const work = useRef({ state, drafts: new Map<string, Draft>(), undo: [] as Gesture[], redo: [] as Gesture[], pump: () => {}, refresh: () => {}, version: 0,
    writing: false, stale: false, refused: new Map<string, string>(), /** Refusées en série : chacune repart seule, pour savoir laquelle l’est vraiment. */ alone: new Set<string>(), removed: new Set<string>(), waiting: [] as PrivateNote[], moves: new Map<string, (note: PrivateNote) => Point & Partial<PrivateNote>>(), typing: false, offline: false, abort: new AbortController() });

  /** Contenus déjà lus ou envoyés, par empreinte : l’état périodique ne donne qu’elle. */
  const contents = useRef(new Map<string, PrivateObject>());
  const [readContents, setReadContents] = useState(0);
  const reading = useRef(false);
  /** Contenus dont la lecture a échoué, et quand la refaire : ils ne retiennent pas les suivants. */
  const unread = useRef(new Map<string, number>());
  /** Contenus que le serveur dit ne plus avoir : ils repartent en entier, ou se retirent sans attendre. */
  const missing = useRef(new Set<string>());
  const returning = useRef(returnObjects);
  returning.current = returnObjects;
  const giveBackObjects = useCallback((notes: readonly PrivateNote[]) => {
    const objects = notes.filter(note => withoutText(note) || holdsContent(note) && (note.object?.url || note.object?.text)).map(asObject);
    if (objects.length) returning.current(objects);
  }, []);
  const contentOf = (state: PrivateState | null, id: string) => state?.notes.find(note => note.id === id)?.object?.content;

  const givenBack = useRef(unsaved);
  givenBack.current = unsaved;
  const setOffline = useCallback((next: boolean) => { work.current.offline = next; showOffline(next); }, []);
  const roundOpen = useRef(active);
  roundOpen.current = active;
  const publishDrafts = useCallback(() => setDrafts(new Map(work.current.drafts)), []);
  const giveBack = useCallback((texts: readonly string[], removals = 0) => {
    const written = texts.flatMap(text => text.trim() || []);
    if (written.length || removals) setUnsaved(current => ({ texts: [...current.texts, ...written], removals: current.removals + removals }));
  }, []);
  /** Sans auteurs, un texte repris d’un objet commun quitte sa place avant le premier envoi : une note ne part qu’une fois la manche lue. */
  const leavePlaces = useCallback(() => {
    const { current } = work;
    const round = current.state?.round;
    if (!round || !current.moves.size) return;
    let moved = false;
    for (const [id, move] of current.moves) {
      const draft = current.drafts.get(id);
      // Encore en attente de sa manche : sa place se choisira quand elle deviendra une note.
      if (!draft) continue;
      current.moves.delete(id);
      if (!round.anonymous || !draft.note) continue;
      const place = move(draft.note);
      const note = { ...draft.note, ...place };
      // Annuler une couleur ou un texte ne doit pas ramener l’ancienne place.
      for (const way of ['undo', 'redo'] as const) {
        current[way] = eachStep(current[way], step => step.id === id && step.note ? { ...step, note: { ...step.note, ...place } } : step);
      }
      current.drafts.set(id, { ...draft, note });
      // Une frappe qui arriverait avant l’affichage repartirait sinon de l’ancienne place.
      latest.current = latest.current.map(shown => shown.id === id ? note : shown);
      moved = true;
    }
    if (moved) publishDrafts();
  }, [publishDrafts]);
  /** Une note déplacée ici mais écrite sur un autre appareil garde sa place et prend le contenu que le serveur garde. */
  const adopt = useCallback((note: PrivateNote, stored: string | undefined): PrivateNote => {
    const { object } = note;
    if (!object || !stored || object.content === undefined || object.content === stored) return note;
    return { ...note, object: { ...contents.current.get(stored), type: object.type, content: stored } };
  }, []);
  /**
   * Ce qu’une écriture jamais partie doit rendre à son auteur, d’après ce que le serveur gardait de la note. `published` : elle a pu rejoindre
   * le tableau. Un droit d’écrire retiré efface au contraire les notes privées, sans rien publier.
   */
  const unsent = useCallback((id: string, note: PrivateNote | null, known: PrivateNote | undefined, published = true): { text?: string; object?: PrivateNote; removals?: number } => {
    // Révélée avant que son retrait arrive : son auteur la croit effacée.
    if (!note) return { removals: known ? 1 : 0 };
    // Seule la place d’un contenu déjà rangé a pu se perdre : il est sur le tableau.
    // Le tableau, lui, est déjà parti : seules les cellules écrites ensuite reviennent, pas une seconde copie de la grille.
    const stored = known?.object?.content === undefined ? undefined : contents.current.get(known.object.content);
    if (note.object?.type === 'table' && note.object.text && stored?.text) return published ? { text: refusedWriting('table', stored.text, note.object.text) }
      // Le tableau se repose si le droit revient ; son texte se copie tout de suite.
      : { object: note, text: refusedWriting('table', '', note.object.text) };
    if (holdsContent(note)) return note.object?.content === undefined || note.object.content !== known?.object?.content ? { object: note } : {};
    return !known && withoutText(note) ? { object: note } : { ...(note.text !== known?.text && { text: note.text }) };
  }, []);
  /** La manche finit pendant une phrase : la suite rejoint son texte, rendu à son auteur, au lieu d’aller au tableau. */
  const keepTail = useCallback(() => {
    const { editing, at } = typed.current;
    typed.current = { at: -Infinity };
    const written = editing !== undefined ? latest.current.find(({ id, text }) => id === editing && (performance.now() - at < 1500 || !text)) : undefined;
    if (written) catchTypedTail(written.text, text => setUnsaved(unsaved => ({ ...unsaved,
      texts: [...unsaved.texts.filter(other => other !== written.text.trim()), text.trim()] })));
  }, []);
  useLayoutEffect(() => { if (!active) keepTail(); }, [active, keepTail]);
  /** `own` : la note dont cet état suit l’envoi. */
  const receive = useCallback((next: PrivateState | null, own?: string) => {
    const { current } = work;
    const previous = current.state?.round?.id;
    if (previous && next?.round?.id === previous) for (const { id, object } of next.notes) {
      const before = contentOf(current.state, id);
      const draft = current.drafts.get(id);
      const stored = object?.content;
      // Un contenu changé ici attend encore sa réponse : lui seul compte.
      if (!stored || draft?.note?.object && draft.note.object.content === undefined) continue;
      if (draft?.note) current.drafts.set(id, { ...draft, note: adopt(draft.note, stored) });
      if (before && before !== stored && id !== own) for (const way of ['undo', 'redo'] as const) {
        current[way] = eachStep(current[way], step => step.id === id && step.note?.object?.content === before ? { ...step, note: adopt(step.note, stored) } : step);
      }
    }
    // La manche s’est terminée avant un dernier envoi, ou avant que cette page la lise : le texte reste à copier, rien n’est publié à la place de son auteur.
    const waiting = next?.round ? [] : current.waiting.splice(0);
    const lost = waiting.map(note => note.text);
    const objects = waiting.filter(note => holdsContent(note) || withoutText(note));
    let removals = 0;
    const keep = (left: ReturnType<typeof unsent>) => {
      if (left.text !== undefined) lost.push(left.text);
      if (left.object) objects.push(left.object);
      removals += left.removals ?? 0;
    };
    if (previous ? next?.round?.id !== previous : !next?.round && current.drafts.size) {
      const known = new Map(current.state?.notes.map(note => [note.id, note]));
      for (const [id, { note }] of current.drafts) keep(unsent(id, note, known.get(id), next !== null));
      current.drafts.clear();
      current.undo = [];
      current.redo = [];
      current.stale = false;
      current.refused.clear();
      current.alone.clear();
      current.removed.clear();
      current.moves.clear();
      publishDrafts();
      keepTail();
      setSelectedId(undefined);
      setEditingId(undefined);
      setError('');
      setCut('');
    } else if (previous && next) {
      // Une note révélée, ici ou depuis un autre onglet, ne revient pas en double par une annulation : l’historique repart de zéro.
      const kept = new Set(next.notes.map(note => note.id));
      if (current.state!.notes.some(({ id }) => !kept.has(id) && !current.removed.has(id))) {
        current.undo = [];
        current.redo = [];
        // Une révélation lourde publie par parts, la manche restant ouverte : ce qui s’écrivait encore dans ces notes revient à son auteur.
        for (const note of current.state!.notes) {
          if (kept.has(note.id) || current.removed.has(note.id)) continue;
          const draft = current.drafts.get(note.id)?.note;
          // Retirée depuis un autre onglet pendant que l’on y écrit : son texte, déjà enregistré, revient quand même.
          if (!draft && note.id === typed.current.editing && performance.now() - typed.current.at < 5_000 && !holdsContent(note)) {
            lost.push(note.text);
            keepTail();
            setEditingId(undefined);
          }
          if (!draft) continue;
          keep(unsent(note.id, draft, note, next.permissions.canSubmit));
          current.drafts.delete(note.id);
          current.refused.delete(note.id);
          if (note.id === typed.current.editing) { keepTail(); setEditingId(undefined); }
        }
        publishDrafts();
      }
    }
    giveBack(lost, removals);
    giveBackObjects(objects);
    if (!next?.round) contents.current.clear();
    current.state = next;
    setState(next);
    leavePlaces();
  }, [adopt, giveBack, giveBackObjects, keepTail, leavePlaces, publishDrafts, unsent]);

  useEffect(() => {
    const { current } = work;
    const abort = current.abort = new AbortController();
    if (!enabled) { receive(null); return; }
    let timer: number | undefined;
    let reading = false;
    let failures = 0;
    let lastWrite = -Infinity;
    current.writing = false;

    function schedule(delay: number) {
      window.clearTimeout(timer);
      if (!abort.signal.aborted) timer = window.setTimeout(run, delay);
    }
    /** Des notes attendent de savoir si leur manche dure encore. */
    const unplaced = () => current.waiting.length > 0 || !current.state?.round && current.drafts.size > 0;
    function nextDraft() {
      // Manche annoncée finie : lire l’état d’abord, pour rendre ses textes à l’auteur au lieu de réessayer sans fin.
      return roundOpen.current && current.state?.round && !current.stale
        && [...current.drafts].filter(([id]) => !current.refused.has(id)).sort(([, a], [, b]) => a.dueAt - b.dueAt)[0];
    }
    /** Tout ce qui est prêt à partir avec cette note. Un retrait, une image ou un tableau partent seuls. */
    function nextSeries() {
      const limit = current.state?.batch ?? 1;
      const ready = limit < 2 ? [] : [...current.drafts].flatMap(([id, { note, version, dueAt }]) => note && !holdsContent(note) && !current.refused.has(id) && !current.alone.has(id)
        && dueAt <= performance.now() + 5 ? [{ note, version, dueAt }] : []).sort((a, b) => a.dueAt - b.dueAt);
      const notes = writtenSeries(ready.map(({ note }) => note), limit);
      return { notes, versions: new Map(ready.slice(0, notes.length).map(({ note, version }) => [note.id, version])) };
    }
    /** Refus qui ne vise aucune note en particulier : la série entière attend. */
    const common = (failure: unknown) => !(failure instanceof PrivateRequestError) || failure.status >= 500 || [401, 408, 429].includes(failure.status)
      || failure.code === 'private_round_changed' || failure.status === 403 && failure.code !== 'workshop_tool_restricted';
    async function sendSeries({ notes, versions }: ReturnType<typeof nextSeries>, roundId: string) {
      const [[id, version]] = versions;
      current.writing = true;
      lastWrite = performance.now();
      try {
        const result = await requestPrivateMode(boardId, accountId, abort.signal, { action: 'save-notes', roundId, notes });
        if (abort.signal.aborted) return;
        for (const [id, version] of versions) if (current.drafts.get(id)?.version === version) current.drafts.delete(id);
        failures = 0;
        setOffline(false);
        setError([...current.refused.values()].at(-1) ?? '');
        receive(result);
        publishDrafts();
      } catch (failure) {
        if (abort.signal.aborted) return;
        if (common(failure)) refuse(failure, { id, version, removal: false, roundId });
        else for (const id of versions.keys()) current.alone.add(id);
      } finally {
        current.writing = false;
        wait();
      }
    }
    current.pump = () => {
      const draft = nextDraft();
      if (draft) schedule(Math.max(0, draft[1].dueAt - performance.now(), lastWrite + writeInterval - performance.now()));
      else if (!current.writing) schedule(0);
    };
    current.refresh = () => schedule(0);
    function wait() {
      const draft = nextDraft();
      if (draft && !failures) schedule(Math.max(0, draft[1].dueAt - performance.now(), lastWrite + writeInterval - performance.now()));
      else if (draft) schedule(Math.min(10_000, 1_500 * 2 ** (failures - 1)));
      else if (unplaced() && !failures) schedule(writeInterval);
      else if (roundOpen.current || current.state?.round || unplaced()) schedule(document.hidden ? 15_000 : failures ? Math.min(15_000, refreshInterval * failures) : refreshInterval);
    }
    async function run() {
      if (abort.signal.aborted || current.writing || reading) return;
      const draft = nextDraft();
      const round = current.state?.round;
      if (draft && round && (failures || draft[1].dueAt <= performance.now() + 5)) {
        const series = draft[1].note && !current.alone.has(draft[0]) && !holdsContent(draft[1].note) ? nextSeries() : undefined;
        if (series && series.notes.length > 1) { await sendSeries(series, round.id); return; }
        const [id, { note, version }] = draft;
        current.writing = true;
        lastWrite = performance.now();
        try {
          const stored = contentOf(current.state, id);
          // Un contenu pas encore relu ici ne peut pas partir en entier.
          const known = note && awaitsContent(note) ? note.object!.content
            : stored !== undefined && missing.current.has(stored) ? undefined : stored;
          const result = await requestPrivateMode(boardId, accountId, abort.signal, note
            ? { action: 'save-note', roundId: round.id, ...writtenNote(note, known) }
            : { action: 'delete-note', roundId: round.id, noteId: id });
          if (abort.signal.aborted) return;
          const kept = contentOf(result, id);
          if (kept && known === undefined) missing.current.delete(kept);
          if (note?.object && kept && !awaitsContent(note)) {
            const { content: _content, ...sent } = note.object;
            contents.current.set(kept, sent);
            // Déplacé pendant l’envoi, l’objet ne renvoie pas le même contenu ; annuler ce déplacement non plus.
            const stamped = (later: PrivateNote): PrivateNote => {
              const { object } = later;
              return object && object.content === undefined && object.url === sent.url && object.text === sent.text && object.points === sent.points
                ? { ...later, object: { ...object, content: kept } } : later;
            };
            const later = current.drafts.get(id);
            if (later?.note) current.drafts.set(id, { ...later, note: stamped(later.note) });
            for (const way of ['undo', 'redo'] as const) current[way] = eachStep(current[way], step => step.id === id && step.note ? { ...step, note: stamped(step.note) } : step);
          }
          if (current.drafts.get(id)?.version === version) current.drafts.delete(id);
          current.alone.delete(id);
          failures = 0;
          setOffline(false);
          setError([...current.refused.values()].at(-1) ?? '');
          receive(result, id);
          publishDrafts();
        } catch (failure) {
          if (abort.signal.aborted) return;
          refuse(failure, { id, version, removal: !note, roundId: round.id });
        } finally {
          current.writing = false;
          wait();
        }
        return;
      }
      if (!roundOpen.current && !round && !unplaced()) return;
      reading = true;
      const { version } = current;
      try {
        const result = await requestPrivateMode(boardId, accountId, abort.signal);
        // Une lecture dépassée par une écriture est ignorée, sauf si elle apprend enfin la manche où ranger ces notes.
        if (abort.signal.aborted || version !== current.version && !(result.round && unplaced())) return;
        failures = 0;
        setOffline(false);
        receive(result);
      } catch (failure) {
        if (!abort.signal.aborted) refuse(failure);
      } finally {
        reading = false;
        wait();
      }
    }
    function refuse(failure: unknown, sent?: { id: string; version: number; removal: boolean; roundId: string }) {
      if (!(failure instanceof PrivateRequestError) || failure.status >= 500 || [401, 408, 429].includes(failure.status)) {
        failures += 1;
        setOffline(true);
        return;
      }
      if (failure.code === 'organization_sso_required') {
        // Preuve expirée : le tableau se cache avec ses textes, au lieu de les rendre ici.
        failures += 1;
        window.dispatchEvent(new CustomEvent(organizationProofMissing, { detail: boardId }));
        return;
      }
      if ([403, 404].includes(failure.status) && failure.code !== 'private_note_not_found' && failure.code !== 'workshop_tool_restricted') {
        failures += 1;
        if (sent || failures > 2) receive(null);
        return;
      }
      if (!sent) return;
      const { id, version, removal } = sent;
      // Remplacée depuis, l’écriture refusée ne dit rien de la suivante.
      const latestWrite = current.drafts.get(id)?.version === version;
      if (failure.code === 'private_round_changed') {
        failures = 0;
        // Refus arrivé après la fin déjà lue : il ne vaut pas pour la manche suivante.
        if (current.state?.round?.id !== sent.roundId) return;
        // La lecture suivante dit si la manche est finie, et garde alors le texte.
        void requestPrivateMode(boardId, accountId, abort.signal).then(result => { if (!abort.signal.aborted) receive(result); }).catch(() => undefined);
        current.stale = true;
        return;
      }
      if (failure.code === 'private_content_missing') {
        // Changé sur un autre appareil, le contenu relu est adopté. Toujours annoncé mais perdu, il repart en entier d’ici.
        const stored = contentOf(current.state, id);
        const read = current.version;
        failures = 1;
        void requestPrivateMode(boardId, accountId, abort.signal).then(result => {
          // Dépassée par une modification faite ici, cette lecture ramènerait l’état en arrière.
          if (abort.signal.aborted || current.version !== read) return;
          if (contentOf(result, id) === stored) {
            if (stored) missing.current.add(stored);
            const note = current.drafts.get(id)?.note;
            if (note && awaitsContent(note)) { current.refused.set(id, failure.message); setError(failure.message); }
          }
          receive(result);
          publishDrafts();
        }).catch(() => undefined);
        return;
      }
      if (!latestWrite) return;
      if (removal || failure.code === 'private_note_closed') {
        if (failure.code === 'private_note_closed') {
          // Déjà sur le tableau : le texte ou l’image revient à son auteur, et un retrait arrivé trop tard se dit.
          const left = unsent(id, current.drafts.get(id)!.note, current.state?.notes.find(note => note.id === id));
          giveBack(left.text === undefined ? [] : [left.text], removal ? 1 : 0);
          if (left.object) giveBackObjects([left.object]);
        }
        current.drafts.delete(id);
        publishDrafts();
        if (!removal) setError(failure.message);
        return;
      }
      // Limite atteinte ou note refusée : elle reste à l’écran, marquée, jusqu’à sa correction.
      current.refused.set(id, failure.message);
      setError(failure.message);
    }
    const wake = () => { if (!document.hidden) schedule(0); };
    schedule(0);
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [accountId, boardId, enabled, giveBack, giveBackObjects, publishDrafts, receive, setOffline, unsent]);

  // Chaque écriture de cette personne est aussi annoncée ici : relire, sans interrompre un envoi en cours.
  useEffect(() => { work.current.refresh(); }, [active, revision]);

  /** Le dernier contenu montré de chaque objet : il reste à l’écran, champ ouvert compris, le temps de lire celui d’un autre appareil. */
  const lastShown = useRef(new Map<string, PrivateObject>());
  const notes = useMemo(() => {
    const shown = new Map(state?.round ? state.notes.map(note => [note.id, holdsContent(note) ? { ...note, object: { ...contents.current.get(note.object!.content ?? ''), ...note.object! } } : note]) : []);
    for (const [id, { note }] of drafts) if (note) shown.set(id, awaitsContent(note) ? { ...note, object: { ...contents.current.get(note.object!.content ?? ''), ...note.object! } } : note); else shown.delete(id);
    const objects = new Map<string, PrivateObject>();
    for (const [id, note] of shown) {
      const before = lastShown.current.get(id);
      const kept = awaitsContent(note) && before ? { ...note, object: before } : note;
      if (kept !== note) shown.set(id, kept);
      if (kept.object && holdsContent(kept) && !awaitsContent(kept)) objects.set(id, kept.object);
    }
    lastShown.current = objects;
    return [...shown.values()];
  }, [state, drafts, readContents]);
  // Après un rechargement, ou depuis un autre onglet : les contenus se relisent un par un, puis se gardent jusqu’à la fin de la manche.
  useEffect(() => {
    if (reading.current || !state?.round) return;
    const next = state.notes.find(({ object }) => object?.content && !contents.current.has(object.content) && (unread.current.get(object.content) ?? 0) <= performance.now());
    if (!next) return;
    reading.current = true;
    const { signal } = work.current.abort;
    requestPrivateContent(boardId, accountId, next.id, signal).then(({ content, object }) => {
      if (signal.aborted || !work.current.state?.round) return;
      contents.current.set(content, object);
      missing.current.delete(content);
      // Changé entre-temps : l’état suivant annonce le nouveau, sans redemander l’ancien aussitôt.
      if (content !== next.object!.content) { unread.current.set(next.object!.content!, performance.now() + 10_000); work.current.refresh(); }
      reading.current = false;
      setReadContents(count => count + 1);
    }, failure => {
      if (signal.aborted) return;
      // Retirée d’un autre onglet, la note a déjà quitté l’état : son contenu n’est pas perdu pour autant.
      if (failure instanceof PrivateRequestError && failure.code === 'private_note_not_found' && contentOf(work.current.state, next.id) === next.object!.content) missing.current.add(next.object!.content!);
      unread.current.set(next.object!.content!, performance.now() + 10_000);
      reading.current = false;
      setReadContents(count => count + 1);
    }).finally(() => { reading.current = false; });
  }, [accountId, boardId, state, readContents]);
  const latest = useRef(notes);
  latest.current = notes;

  const write = useCallback((id: string, note: PrivateNote | null, typing = false) => {
    const { current } = work;
    if (note) note = adopt(note, contentOf(current.state, id));
    // Une étape d’annulation a pu être prise avant la lecture du contenu.
    const loaded = note && awaitsContent(note) ? contents.current.get(note.object!.content ?? '') : undefined;
    if (note && loaded) note = { ...note, object: { ...loaded, ...note.object! } };
    current.version += 1;
    current.drafts.set(id, { note, version: current.version, dueAt: performance.now() + (typing ? typingDelay : 0) });
    // Une note retirée libère une place : les notes refusées repartent.
    if (note) { current.refused.delete(id); current.removed.delete(id); } else { current.refused.clear(); current.removed.add(id); }
    publishDrafts();
    current.pump();
  }, [adopt, publishDrafts]);
  const remember = useCallback((...steps: Step[]) => {
    const { current } = work;
    const kept = steps.map(step => {
      // L’écran peut montrer encore l’ancien contenu : l’annuler ne doit pas effacer celui d’un autre appareil.
      const stored = contentOf(current.state, step.id);
      return { ...step, note: step.note && (stored && missing.current.has(stored) ? step.note : adopt(step.note, stored)) };
    });
    current.undo = [...current.undo.slice(1 - historyLimit), { steps: kept, after: order.current() }];
    current.redo = [];
  }, [adopt]);
  const find = (id: string) => latest.current.find(note => note.id === id) ?? null;

  /** Pose des notes, toutes ou aucune. Dès l’annonce de la manche : elles partent quand cette page l’a lue. */
  const add = useCallback((created: readonly PrivateNote[]) => {
    const { round, permissions } = work.current.state ?? {};
    if (round ? !permissions?.canSubmit : !roundOpen.current) { setError(t('Le mode privé se prépare. Réessayez dans un instant.')); return false; }
    if (latest.current.length + created.length > privateNoteLimits.perPerson) {
      setError(t('Chacun peut poser {perPerson} objets pendant le mode privé.', { perPerson: privateNoteLimits.perPerson }));
      return false;
    }
    if (created.some(note => note.text.length > privateNoteLimits.text)) {
      setError(t('Un objet privé contient 1 000 caractères au plus.'));
      return false;
    }
    if (work.current.state && !work.current.state.objects && created.some(note => note.object)) {
      setError(t('Cette version du serveur ne garde privés que les post-it.'));
      return false;
    }
    if (work.current.state && !work.current.state.contents && created.some(holdsContent)) {
      setError(t('Cette version du serveur ne garde pas les images ni les tableaux en privé.'));
      return false;
    }
    if (created.some(awaitsContent)) { setError(contentAwaited); return false; }
    setError('');
    for (const note of created) write(note.id, note);
    // Une série, un collage : un seul geste, donc une seule annulation.
    if (created.length) remember(...created.map(({ id }) => ({ id, note: null })));
    latest.current = [...latest.current, ...created];
    return true;
  }, [remember, write]);
  // Un post-it parti avant l’annonce de la manche est refusé par le serveur : il devient une note privée dès qu’elle est lue.
  const claim = useCallback(() => {
    const { current } = work;
    if (!current.waiting.length || !current.state?.round && !roundOpen.current) return;
    const claimed = current.waiting.splice(0);
    const added = add(claimed);
    leavePlaces();
    if (!added) {
      giveBack(claimed.map(note => note.text));
      giveBackObjects(claimed);
    }
    else if (claimed.length === 1) {
      setSelectedId(claimed[0].id);
      setEditingId(isWritable(claimed[0]) && (current.typing || opensEmpty(claimed[0])) ? claimed[0].id : undefined);
    }
  }, [add, giveBack, giveBackObjects, leavePlaces]);
  /** `move` rend une autre place à un texte repris d’un objet que les autres ont vu : elle sert si la manche est sans auteurs. */
  const reclaim = useCallback((created: readonly PrivateNote[], typing = false, move?: (note: PrivateNote) => Point & Partial<PrivateNote>) => {
    const { current } = work;
    if (move) for (const { id } of created) current.moves.set(id, move);
    current.waiting.push(...created);
    current.typing = typing;
    claim();
    if (!current.waiting.length) return;
    // Seule une lecture partie après ce refus dit si la manche dure encore.
    current.version += 1;
    current.refresh();
  }, [claim]);
  useEffect(claim, [claim, state, active]);
  const change = useCallback((id: string, patch: Partial<PrivateNote>, typing = false) => {
    const note = find(id);
    // La note a quitté la manche pendant la saisie d’une cellule : le tableau écrit revient à son auteur, au lieu de disparaître.
    if (!note && patch.object?.type === 'table' && patch.object.text) { giveBack([refusedWriting('table', '', patch.object.text)]); return; }
    if (!note || Object.entries(patch).every(([key, value]) => note[key as keyof PrivateNote] === value)) return;
    if (patch.text !== undefined) typed.current.at = performance.now();
    if (!typing) remember({ id, note });
    write(id, { ...note, ...patch }, typing);
  }, [giveBack, remember, write]);
  /** Une saisie entière s’annule d’un coup. */
  const endTyping = useCallback((id: string, before: PrivateNote) => {
    const note = find(id);
    if (!note) return;
    // Un texte laissé vide ne se verrait plus : il part, comme sur le tableau.
    if (note.object?.type === 'text' && !note.text.trim() && work.current.state?.round) {
      if (before.text.trim()) remember({ id, note: { ...before, x: note.x, y: note.y } });
      write(id, null);
      // La place d’avant la saisie a pu être quittée exprès : annuler un texte n’y ramène pas.
    } else if (note.text !== before.text) { remember({ id, note: { ...before, x: note.x, y: note.y } }); write(id, note); }
  }, [remember, write]);
  const remove = useCallback((id: string) => {
    const note = find(id);
    if (!note) return;
    // Retiré avant d’être relu, un contenu serait perdu : l’annulation n’aurait rien à renvoyer.
    const stored = contentOf(work.current.state, id);
    const outdated = stored !== undefined && note.object?.content !== undefined && note.object.content !== stored && !missing.current.has(stored);
    if (outdated || awaitsContent(note) && !missing.current.has(note.object!.content!)) { setError(contentAwaited); return; }
    remember({ id, note });
    write(id, null);
    setSelectedId(undefined);
    setEditingId(undefined);
  }, [remember, write]);
  const travel = useCallback((from: 'undo' | 'redo', to: 'undo' | 'redo') => {
    const { current } = work;
    const gesture = current[from].at(-1);
    if (!gesture) return false;
    current[from] = current[from].slice(0, -1);
    // Les pas qui restent de ce geste suivent un identifiant changé en chemin, comme ceux des autres.
    const left = [...gesture.steps];
    const back: Step[] = [];
    current[to] = [...current[to], { steps: back, after: order.current() }];
    for (let step = left.pop(); step; step = left.pop()) {
    const shown = find(step.id);
    const present = shown && adopt(shown, contentOf(current.state, step.id));
    let { id } = step;
    if (step.note && !present) {
      // Le serveur ne reprend pas l’identifiant d’une note retirée : la note rétablie en reçoit un nouveau.
      id = crypto.randomUUID();
      const former = step.id;
      const rename = (entry: Step): Step => entry.id === former ? { id, note: entry.note && { ...entry.note, id } } : entry;
      const renamed = (entry: Gesture): Gesture => ({ ...entry, steps: entry.steps === back ? back : entry.steps.map(rename) });
      current.undo = current.undo.map(renamed);
      current.redo = current.redo.map(renamed);
      left.splice(0, left.length, ...left.map(rename));
    }
    back.push({ id, note: present });
    let { note } = step;
    const past = note?.object?.content;
    if (note && past !== undefined && present && present.object?.content !== past) {
      // Revenir à un contenu d’avant est un vrai changement : il part en entier.
      const { content: _content, ...whole } = { ...contents.current.get(past), ...note.object! };
      if (!awaitsContent({ ...note, object: whole })) note = { ...note, object: whole };
    }
    write(id, note && { ...note, id });
    if (step.note) setSelectedId(id); else setSelectedId(undefined);
    }
    return true;
  }, [adopt, write]);
  /** Rang du geste du tableau commun que suivait le dernier geste privé de cette pile ; rien si elle est vide. */
  const lastGesture = useCallback((pile: 'undo' | 'redo') => work.current[pile].at(-1)?.after, []);
  const undo = useCallback(() => travel('undo', 'redo'), [travel]);
  const redo = useCallback(() => travel('redo', 'undo'), [travel]);

  const perform = useCallback(async (command: Command) => {
    const { current } = work;
    const round = current.state?.round;
    if (busy || command.action !== 'start' && !round) return false;
    setBusy(true);
    setError('');
    try {
      // Ce qui est à l’écran part avant la révélation.
      if (command.action === 'close' || command.action === 'reveal-own') {
        for (const draft of current.drafts.values()) draft.dueAt = 0;
        current.pump();
        // Une série collée part au rythme admis par le serveur : laisser le temps à chacun de ses objets.
        const heavy = [...current.drafts.values()].some(({ note }) => note && holdsContent(note));
        const limit = performance.now() + (heavy ? 60_000 : 8_000) + current.drafts.size * writeInterval;
        while (current.drafts.size > current.refused.size && !current.stale && performance.now() < limit) await new Promise(resolve => window.setTimeout(resolve, 60));
        if (current.drafts.size && !current.abort.signal.aborted) {
          const refusal = [...current.refused.values()].at(-1);
          setError(refusal ? t('{refusal} Retirez le dernier objet posé, puis réessayez.', { refusal }) : t('Un objet n’est pas encore enregistré. Réessayez dans un instant.'));
          return false;
        }
      }
      current.version += 1;
      const result = await requestPrivateMode(boardId, accountId, current.abort.signal,
        (command.action === 'start' ? command : { ...command, roundId: round!.id }) as PrivateAction);
      receive(result);
      return true;
    } catch (failure) {
      // Le démarrage ou la fin peut relancer la lecture avant la réponse : l’état relu fait foi.
      if (current.abort.signal.aborted || failure instanceof DOMException && failure.name === 'AbortError') return true;
      setError(failure instanceof PrivateRequestError ? failure.message : t('Le serveur n’a pas répondu. Vérifiez l’état du mode privé.'));
      return false;
    } finally {
      setBusy(false);
      current.pump();
    }
  }, [accountId, boardId, busy, receive]);

  /** Vrai tant qu’un changement n’est pas confirmé, ou qu’un texte rendu reste à copier : quitter le tableau le perdrait. */
  /** Le tableau se démonte : les textes encore à copier, et ceux que le serveur n’a pas reçus. */
  const unsentTexts = useCallback(() => {
    const { drafts, state, waiting } = work.current;
    const known = new Map(state?.notes.map(note => [note.id, note]));
    return [...givenBack.current.texts, ...waiting.map(note => note.text),
      ...[...drafts].flatMap(([id, { note }]) => note ? unsent(id, note, known.get(id), false).text ?? [] : [])];
  }, [unsent]);
  const hasUnsaved = useCallback(() => work.current.drafts.size > 0 || work.current.waiting.length > 0 || givenBack.current.texts.length > 0, []);
  const leaveNotice = useCallback(() => {
    const { drafts, waiting, offline } = work.current;
    if (!drafts.size && !waiting.length) return t('Un texte du mode privé reste à copier. Copiez-le ou fermez son message avant de quitter le tableau.');
    return offline ? t('Un objet privé n’est pas encore enregistré. Attendez le retour de la connexion avant de quitter le tableau.')
      : t('Un objet privé n’est pas encore enregistré. Attendez un instant, ou retirez-le, avant de quitter le tableau.');
  }, []);
  const select = useCallback((id: string | undefined, edit = false) => {
    setCut('');
    setSelectedId(id);
    setEditingId(edit ? id : undefined);
  }, []);

  return {
    round: state?.round ?? null, permissions: state?.permissions, outlines: state?.round ? state.outlines : [], notes, busy, error: error || cut, setError,
    pastedDone: () => setCut(''),
    pasted: (field: HTMLTextAreaElement, text: string) => {
      const lost = cutFromPaste(field, text, privateNoteLimits.text);
      setCut(lost ? cutPasteNotice(lost, privateNoteLimits.text) : '');
    },
    keepsObjects: state?.objects ?? true, keepsContents: state?.contents ?? true, unsavedIds: drafts, offline, unsaved, dismissUnsaved: () => setUnsaved(nothingUnsaved), selectedId, editingId,
    canUndo: work.current.undo.length > 0, canRedo: work.current.redo.length > 0, select, lastGesture, add, reclaim, change, endTyping, remove, undo, redo, perform, hasUnsaved, unsentTexts, leaveNotice,
  };
}

export type PrivateMode = ReturnType<typeof usePrivateMode>;
