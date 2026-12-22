import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, request } from '../home/workspace-api';
import { scenePatience } from './library-data';
import { repeatedLibraryScene, type LibraryScene } from './library-scene';

/** Une pose confirmée : l’historique garde de quoi la désigner et la refaire. */
export type PlacedScene = { id: string; draftScope: string; scene: LibraryScene };
type Entry = { order: number; scenePlacement?: PlacedScene };
type Receipt = { id: string; action: 'place' | 'undo'; revision: number };
type Attempt<History, Selection> = PlacedScene & { previousId?: string; order: number; history?: History; selection: Selection };

const texts = {
  place: { sending: 'Pose du contenu…', waiting: 'La pose attend le retour de la connexion.' },
  undo: { sending: 'Retrait du contenu…', waiting: 'Le retrait attend le retour de la connexion.' },
};

/**
 * Pose un contenu entier en une demande, et une seule étape d’historique. Les demandes partent dans l’ordre des gestes ;
 * une demande sans réponse repart sous le même numéro, que le serveur ne traite qu’une fois.
 */
export function useScenePlacement<History extends Entry, Selection>(options: {
  boardId: string;
  accountId: string;
  live: boolean;
  /** Portée d’écriture, ou rien tant que ce tableau ne peut pas recevoir de contenu. */
  scope: () => string | null;
  clock: { historyOrder: number };
  /** Attend que les objets n’aient plus de modification à confirmer. */
  settled: (objectIds: string[]) => Promise<unknown>;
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
  const [progress, setProgress] = useState<{ waiting: boolean; message: string }>();
  const { live } = options;

  const settle = useCallback((current: Attempt<History, Selection>, revision: number) => {
    const { clock, record, setUndoHistory, setRedoHistory, placed } = host.current;
    const { previousId, history, order, selection, id, draftScope, scene } = current;
    const placement = { id, draftScope, scene };
    const entry = record(placement, order, revision);
    if (previousId) {
      setUndoHistory(entries => entries.filter(item => item !== history));
      if (clock.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
      return;
    }
    setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
    if (history) setRedoHistory(entries => entries.filter(item => item !== history));
    else if (clock.historyOrder === order) setRedoHistory([]);
    placed(placement, revision, selection);
  }, []);

  /** Rend `false` si la réponse manque encore. */
  const deliver = useCallback(async (current: Attempt<History, Selection>, signal: AbortSignal) => {
    const { boardId, accountId, scope, notify, settled, setUndoHistory, setRedoHistory } = host.current;
    const { id, draftScope, previousId, scene, history } = current;
    const allowed = scope();
    if (allowed !== draftScope) {
      // Retirés puis rendus, les droits ne valent plus pour une demande faite avant.
      if (allowed) notify('Vos droits sur ce tableau ont changé. Recommencez ce geste.');
      return Boolean(allowed);
    }
    if (previousId) await settled(scene.objects.map(object => object.id));
    const body = previousId ? { action: 'undo', id, draftScope, previousId } : { action: 'place', id, draftScope, scene };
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
        // Garder une étape qui ne passera plus bloquerait toutes les précédentes. Une manche privée, elle, finira.
        if (history && failure.status === 409 && failure.code !== 'scene_placement_private_round') {
          (previousId ? setUndoHistory : setRedoHistory)(entries => entries.filter(item => item !== history));
        }
        notify(failure.message);
        return true;
      }
    }
    return false;
  }, [settle]);

  const send = useCallback(async () => {
    const signal = lifetime.current?.signal;
    if (sending.current || !signal || signal.aborted) return;
    sending.current = true;
    setProgress(undefined);
    let current: Attempt<History, Selection> | undefined;
    while (!signal.aborted && (current = queue.current[0])) {
      const message = texts[current.previousId ? 'undo' : 'place'];
      const slow = window.setTimeout(() => setProgress({ waiting: false, message: message.sending }), 1000);
      const answered = await deliver(current, signal);
      window.clearTimeout(slow);
      if (signal.aborted) return;
      setProgress(answered ? undefined : { waiting: true, message: message.waiting });
      if (!answered) break;
      queue.current.shift();
    }
    sending.current = false;
  }, [deliver]);

  useEffect(() => {
    const controller = lifetime.current = new AbortController();
    return () => {
      controller.abort();
      queue.current = [];
      sending.current = false;
    };
  }, []);
  useEffect(() => { if (live) void send(); }, [live, send]);

  /** Vrai si une demande attend sa réponse ; elle repart au besoin, avant tout autre geste d’historique. */
  const resume = useCallback(() => {
    if (!queue.current.length) return false;
    void send();
    return true;
  }, [send]);

  const begin = useCallback((scene: LibraryScene, history?: History, previousId?: string) => {
    const { scope, clock, selection, notify } = host.current;
    const draftScope = scope();
    if (lifetime.current?.signal.aborted) return false;
    if (!draftScope || history && history.scenePlacement?.draftScope !== draftScope) {
      notify('Rouvrez le tableau en édition pour poser ou retirer ce contenu.');
      return false;
    }
    queue.current.push({ id: crypto.randomUUID(), draftScope, scene, history, previousId, selection: selection(),
      order: previousId ? clock.historyOrder : ++clock.historyOrder });
    void send();
    return true;
  }, [send]);

  const place = useCallback((scene: LibraryScene) => begin(scene), [begin]);
  const undo = useCallback((entry: History) => begin(entry.scenePlacement!.scene, entry, entry.scenePlacement!.id), [begin]);
  const redo = useCallback((entry: History) => begin(repeatedLibraryScene(entry.scenePlacement!.scene), entry), [begin]);
  return { progress, resume, place, undo, redo };
}
