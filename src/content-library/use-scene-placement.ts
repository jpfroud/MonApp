import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { followCopies } from '../history-copies';
import { ApiError, request } from '../home/workspace-api';
import type { BoardObject } from '../model';
import { scenePatience } from './library-data';
import { repeatedLibraryScene, type LibraryScene } from './library-scene';

/** Une pose confirmée : l’historique garde de quoi la désigner et la refaire. */
export type PlacedScene = { id: string; draftScope: string; scene: LibraryScene };
/** Ce qui permet d’écrire sur le tableau, ou ce qui l’empêche pour l’instant ou pour de bon. */
export type PlacementAccess = 'ready' | 'offline' | 'private' | 'revoked';
type Entry = { order: number; undo: unknown[]; redo: unknown[]; scenePlacement?: PlacedScene };
type Receipt = { id: string; action: 'place' | 'undo'; revision: number };
type Attempt<History, Selection> = PlacedScene & {
  previousId?: string; order: number; history?: History; selection: Selection;
  /** Nouveaux identifiants d’un contenu rétabli, que les gestes suivants de l’historique doivent viser. */
  copies?: ReadonlyMap<string, string>;
};

const texts = {
  place: { sending: 'Pose du contenu…', offline: 'La pose attend le retour de la connexion.', private: 'La pose attend la fin de la manche privée.',
    unanswered: 'Le serveur n’a pas confirmé la pose.', dropped: 'Pose abandonnée. Si le contenu apparaît quand même, supprimez-le du tableau.' },
  undo: { sending: 'Retrait du contenu…', offline: 'Le retrait attend le retour de la connexion.', private: 'Le retrait attend la fin de la manche privée.',
    unanswered: 'Le serveur n’a pas confirmé le retrait.', dropped: 'Retrait abandonné.' },
};
const refusals = {
  ready: 'Rouvrez le tableau pour poser ou retirer ce contenu.',
  offline: 'Attendez le retour de la connexion pour poser ou retirer un contenu.',
  private: 'Attendez la fin de la manche privée pour poser ou retirer un contenu.',
  revoked: 'Vous ne pouvez plus modifier ce tableau.',
};
const actionOf = ({ previousId }: { previousId?: string }) => previousId ? 'undo' : 'place';
/** Refus qui passeront : session à rouvrir, trop d’envois, manche privée. Le geste reste alors dans l’historique. */
const passing = ({ status, code }: ApiError) => status === 401 || status === 429 || code === 'scene_placement_private_round';

/**
 * Pose un contenu entier en une demande, et une seule étape d’historique. Les demandes partent dans l’ordre des gestes ;
 * une demande sans réponse repart sous le même numéro, que le serveur ne traite qu’une fois.
 */
export function useScenePlacement<History extends Entry, Selection>(options: {
  boardId: string;
  accountId: string;
  access: PlacementAccess;
  /** Portée d’écriture, ou rien tant que ce tableau ne peut pas recevoir de contenu. */
  scope: () => string | null;
  /** Vrai tant qu’une demande n’a pas reçu sa réponse. */
  writing: RefObject<boolean>;
  clock: { historyOrder: number };
  /** Attend que les objets n’aient plus de modification à confirmer. */
  settled: (objectIds: string[]) => Promise<unknown>;
  /** Réglages qu’un geste annulé a laissés en clair sur ces objets, qui ne les portaient pas. */
  restored: (objects: readonly BoardObject[]) => { objectId: string; fields: Record<string, unknown> }[];
  record: (placement: PlacedScene, order: number, afterRevision: number) => History;
  setUndoHistory: Dispatch<SetStateAction<History[]>>;
  setRedoHistory: Dispatch<SetStateAction<History[]>>;
  selection: () => Selection;
  placed: (placement: PlacedScene, revision: number, selection: Selection) => void;
  notify: (message: string) => void;
}) {
  const host = useRef(options);
  useLayoutEffect(() => { host.current = options; });
  const queue = useRef<Attempt<History, Selection>[]>([]);
  const lifetime = useRef<AbortController>(undefined);
  const sending = useRef(false);
  const [progress, setProgress] = useState<{ waiting: boolean; action: 'place' | 'undo' }>();
  const { access, writing } = options;

  const settle = useCallback((current: Attempt<History, Selection>, revision: number) => {
    const { clock, record, setUndoHistory, setRedoHistory, placed } = host.current;
    const { previousId, history, copies, order, selection, id, draftScope, scene } = current;
    const placement = { id, draftScope, scene };
    const entry = record(placement, order, revision);
    if (previousId) {
      setUndoHistory(entries => entries.filter(item => item !== history));
      if (clock.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
      return;
    }
    setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
    if (history) setRedoHistory(entries => {
      const others = entries.filter(item => item !== history);
      return copies ? followCopies(others, copies) : others;
    });
    else if (clock.historyOrder === order) setRedoHistory([]);
    placed(placement, revision, selection);
  }, []);

  /** Une étape qui ne passera plus bloquerait toutes les précédentes. */
  const forget = useCallback((attempts: readonly Attempt<History, Selection>[]) => {
    const steps = new Set(attempts.map(({ history }) => history));
    const others = (entries: History[]) => entries.some(entry => steps.has(entry)) ? entries.filter(entry => !steps.has(entry)) : entries;
    host.current.setUndoHistory(others);
    host.current.setRedoHistory(others);
  }, []);

  /** Renonce à toutes les demandes en attente. */
  const drop = useCallback((reason?: string) => {
    const dropped = queue.current.splice(0);
    writing.current = false;
    setProgress(undefined);
    if (!dropped.length) return;
    forget(dropped);
    host.current.notify(reason ?? (dropped.length > 1 ? 'Gestes en attente abandonnés.' : texts[actionOf(dropped[0])].dropped));
  }, [forget, writing]);

  /** Rend `false` si la réponse manque encore. */
  const deliver = useCallback(async (current: Attempt<History, Selection>, signal: AbortSignal) => {
    const { boardId, accountId, scope, notify, settled, restored } = host.current;
    const { id, draftScope, previousId, scene } = current;
    const allowed = scope();
    if (allowed !== draftScope) {
      // Retirés puis rendus, les droits ne valent plus pour une demande faite avant.
      if (allowed) notify('Vos droits sur ce tableau ont changé. Recommencez ce geste.');
      return Boolean(allowed);
    }
    if (previousId) await settled(scene.objects.map(object => object.id));
    const body = previousId ? { action: 'undo', id, draftScope, previousId, restored: restored(scene.objects) } : { action: 'place', id, draftScope, scene };
    for (let left = 2; left > 0 && !signal.aborted; left -= 1) {
      try {
        const { receipt } = await request<{ receipt?: Receipt }>(`/api/boards/${encodeURIComponent(boardId)}/scene-placements`, signal, 'POST', body,
          { 'X-MonApp-Account': accountId }, scenePatience);
        if (signal.aborted) break;
        if (receipt?.id !== id || !Number.isSafeInteger(receipt.revision)) continue;
        settle(current, receipt.revision);
        return true;
      } catch (failure) {
        if (signal.aborted) break;
        if (!(failure instanceof ApiError) || failure.status < 400 || failure.status >= 500) continue;
        if (!passing(failure)) forget([current]);
        notify(failure.message);
        return true;
      }
    }
    return false;
  }, [forget, settle]);

  const send = useCallback(async () => {
    const signal = lifetime.current?.signal;
    if (sending.current || !signal || signal.aborted) return;
    sending.current = true;
    setProgress(undefined);
    const revoked = () => host.current.access === 'revoked';
    let current: Attempt<History, Selection> | undefined;
    while (!signal.aborted && (current = queue.current[0])) {
      if (revoked()) { drop(refusals.revoked); break; }
      const action = actionOf(current);
      const slow = window.setTimeout(() => setProgress({ waiting: false, action }), 1000);
      const answered = await deliver(current, signal);
      window.clearTimeout(slow);
      if (signal.aborted) return;
      if (!answered && revoked()) continue;
      setProgress(answered ? undefined : { waiting: true, action });
      if (!answered) break;
      queue.current.shift();
      writing.current = queue.current.length > 0;
    }
    sending.current = false;
  }, [deliver, drop, writing]);

  useEffect(() => {
    const controller = lifetime.current = new AbortController();
    return () => {
      controller.abort();
      queue.current = [];
      writing.current = false;
      sending.current = false;
    };
  }, [writing]);
  // Une demande retenue repart dès que l’écriture est de nouveau possible, et s’efface si elle ne l’est plus.
  useEffect(() => { if (access === 'ready' || access === 'revoked') void send(); }, [access, send]);

  /** Vrai si une demande attend sa réponse ; elle repart au besoin, avant tout autre geste d’historique. */
  const resume = useCallback(() => {
    if (!queue.current.length) return false;
    void send();
    return true;
  }, [send]);
  const abandon = useCallback(() => { if (!sending.current) drop(); }, [drop]);

  const begin = useCallback((scene: LibraryScene, step: Pick<Attempt<History, Selection>, 'history' | 'previousId' | 'copies'> = {}) => {
    const { access, scope, clock, selection, notify } = host.current;
    const draftScope = scope();
    if (lifetime.current?.signal.aborted) return false;
    if (!draftScope || step.history && step.history.scenePlacement?.draftScope !== draftScope) {
      notify(refusals[access]);
      return false;
    }
    queue.current.push({ ...step, id: crypto.randomUUID(), draftScope, scene, selection: selection(),
      order: step.previousId ? clock.historyOrder : ++clock.historyOrder });
    writing.current = true;
    void send();
    return true;
  }, [send, writing]);

  const place = useCallback((scene: LibraryScene) => begin(scene), [begin]);
  const undo = useCallback((history: History) => begin(history.scenePlacement!.scene, { history, previousId: history.scenePlacement!.id }), [begin]);
  const redo = useCallback((history: History) => {
    const { scene, copies } = repeatedLibraryScene(history.scenePlacement!.scene);
    return begin(scene, { history, copies });
  }, [begin]);
  const cause = access === 'offline' || access === 'private' ? access : 'unanswered';
  return { resume, abandon, place, undo, redo,
    progress: progress && { message: texts[progress.action][progress.waiting ? cause : 'sending'], waiting: progress.waiting, retry: progress.waiting && cause === 'unanswered' } };
}
