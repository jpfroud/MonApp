import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { ApiError, request } from '../home/workspace-api';
import type { BoardObject } from '../model';
import { libraryMessage, scenePatience } from './library-data';
import { repeatedLibraryScene, type LibraryScene } from './library-scene';
import { followPlacement, type ReturnedContent } from './placement-history';
import { plural, t } from '../i18n/text.ts';
import { largeSceneLimits } from '../../server/large-scene.mjs';

/** Une pose confirmée : l’historique garde de quoi la désigner et la refaire. */
export type PlacedScene = { id: string; draftScope: string; scene: LibraryScene };
/** Ce qui permet d’écrire sur le tableau, ou ce qui l’empêche pour l’instant ou pour de bon. */
export type PlacementAccess = 'ready' | 'offline' | 'private' | 'busy' | 'revoked';
type Entry = { order: number; undo: unknown[]; redo: object[]; scenePlacement?: PlacedScene };
/** `kept` : objets changés par d’autres, laissés par le retrait d’une grande copie. */
type Receipt = { id: string; action: 'place' | 'undo'; revision: number; kept?: number };
type Attempt<History, Selection> = {
  id: string; draftScope: string; order: number; selection: Selection;
  /** Le contenu, ou de quoi le lire à son tour. */
  scene: LibraryScene | (() => Promise<LibraryScene>);
  previousId?: string; history?: History;
  /** Nouveaux identifiants d’un contenu rétabli, que les gestes suivants de l’historique doivent viser. */
  copies?: ReadonlyMap<string, string>;
  /** Une demande est restée sans réponse : elle est peut-être écrite. */
  uncertain?: boolean;
  /** Révision annoncée par la réponse : la demande est écrite, ses objets arrivent par la liaison en direct. */
  written?: number;
  /** Objets que ce retrait a laissés. */
  kept?: number;
};
/** Ce qui retient une demande : une réponse qui manque, des modifications encore en route, ou un tableau que cette page ne peut pas modifier pour l’instant. */
type Hold = 'unanswered' | 'unsettled' | 'busy';

const texts = {
  place: { sending: t('Pose du contenu…'), offline: t('La pose attend le retour de la connexion.'), private: t('La pose attend la fin du mode privé.'),
    busy: t('La pose attend que le tableau soit de nouveau modifiable.'), unanswered: t('Le serveur n’a pas confirmé la pose.'),
    dropped: t('Pose abandonnée. Si le contenu apparaît quand même, supprimez-le du tableau.'), written: t('Ce contenu est déjà posé. Annulez pour le retirer.') },
  undo: { sending: t('Retrait du contenu…'), offline: t('Le retrait attend le retour de la connexion.'), private: t('Le retrait attend la fin du mode privé.'),
    busy: t('Le retrait attend que le tableau soit de nouveau modifiable.'), unanswered: t('Le serveur n’a pas confirmé le retrait.'),
    dropped: t('Retrait abandonné. Si le contenu disparaît quand même, posez-le de nouveau.'), written: t('Ce contenu est déjà retiré.') },
};
const unsettled = t('Vos dernières modifications de ce contenu ne sont pas encore enregistrées.');
const refusals = {
  ready: t('Rouvrez le tableau pour poser ou retirer ce contenu.'),
  offline: t('Attendez le retour de la connexion pour poser ou retirer un contenu.'),
  private: t('Attendez la fin du mode privé pour poser ou retirer un contenu.'),
  busy: t('Ce tableau n’est pas modifiable pour l’instant. Réessayez ensuite.'),
  revoked: t('Vous ne pouvez plus modifier ce tableau.'),
};
const actionOf = ({ previousId }: { previousId?: string }) => previousId ? 'undo' : 'place';
/** Refus qui passeront : session à rouvrir, trop d’envois, mode privé, outil retiré pour un temps. Le geste reste alors dans l’historique. */
const passing = ({ status, code }: ApiError) => status === 401 || status === 429 || code === 'scene_placement_private_round' || code === 'workshop_tool_restricted';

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
  /** Vrai tant qu’une demande n’est pas réglée. */
  writing: RefObject<boolean>;
  /** Révision du tableau que cette page affiche. */
  revision: number;
  clock: { historyOrder: number };
  /** Attend que les objets n’aient plus de modification à confirmer ; « false » si la confirmation tarde. */
  settled: (objectIds: string[]) => Promise<boolean>;
  /** Réglages qu’un geste annulé a laissés en clair sur ces objets, qui ne les portaient pas. */
  restored: (objects: readonly BoardObject[]) => { objectId: string; fields: Record<string, unknown> }[];
  record: (placement: PlacedScene, order: number, afterRevision: number) => History;
  /** Ce contenu vient de revenir, un objet par révision jusqu’à celle-ci. */
  returned: (placement: PlacedScene, revision: number) => ReturnedContent;
  setUndoHistory: Dispatch<SetStateAction<History[]>>;
  setRedoHistory: Dispatch<SetStateAction<History[]>>;
  selection: () => Selection;
  placed: (placement: PlacedScene, revision: number, selection: Selection) => void;
  notify: (message: string) => void;
}) {
  const host = useRef(options);
  useLayoutEffect(() => { host.current = options; });
  const queue = useRef<Attempt<History, Selection>[]>([]);
  const alive = useRef(false);
  /** Envoi en cours ; l’abandonner coupe aussi sa demande. */
  const flight = useRef<AbortController>(undefined);
  /** Une réponse précède parfois ses objets : ce qui attend qu’ils soient là. */
  const arrival = useRef<{ revision: number; resolve: () => void }>(undefined);
  /** L’écriture est redevenue possible pendant un envoi. */
  const woken = useRef(false);
  /** Combien de fois chaque étape a été refusée comme une demande inconnue. */
  const unknown = useRef(new WeakMap<object, number>());
  const [progress, setProgress] = useState<{ action: 'place' | 'undo'; state: 'sending' | Hold }>();
  const [pending, setPending] = useState(false);
  const { access, revision, writing } = options;

  const mark = useCallback(() => {
    writing.current = queue.current.length > 0;
    setPending(writing.current);
  }, [writing]);

  useEffect(() => {
    if (!arrival.current || revision < arrival.current.revision) return;
    arrival.current.resolve();
    arrival.current = undefined;
  }, [revision]);

  const settle = useCallback((current: Attempt<History, Selection>, scene: LibraryScene, revision: number, kept = 0) => {
    const { clock, record, returned, setUndoHistory, setRedoHistory, placed } = host.current;
    const { previousId, history, copies, order, selection, id, draftScope } = current;
    const placement = { id, draftScope, scene };
    const entry = record(placement, order, revision);
    if (previousId) {
      setUndoHistory(entries => entries.filter(item => item !== history));
      if (kept) {
        // Une partie est restée : reposer le tout la doublerait.
        host.current.notify(plural(kept, 'Un objet changé ou repris depuis par une autre personne reste sur le tableau.', '{count} objets changés ou repris depuis, ou qui en dépendent, restent sur le tableau.', { count: kept }));
      } else if (clock.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
      return;
    }
    setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
    if (history) {
      const content = returned(placement, revision);
      setRedoHistory(entries => followPlacement(entries.filter(item => item !== history), scene.objects, content, revision, copies));
    } else if (clock.historyOrder === order) setRedoHistory([]);
    placed(placement, revision, selection);
  }, []);

  /** Une étape qui ne passera plus bloquerait toutes les précédentes. */
  const forget = useCallback((attempts: readonly Attempt<History, Selection>[]) => {
    const steps = new Set(attempts.map(({ history }) => history));
    const others = (entries: History[]) => entries.some(entry => steps.has(entry)) ? entries.filter(entry => !steps.has(entry)) : entries;
    host.current.setUndoHistory(others);
    host.current.setRedoHistory(others);
  }, []);

  /** Renonce à toutes les demandes en attente, même à celle qui est en route. */
  const drop = useCallback((reason?: string) => {
    flight.current?.abort();
    flight.current = arrival.current = undefined;
    const [first, ...others] = queue.current.splice(0);
    mark();
    setProgress(undefined);
    if (!first) return;
    const { written } = first;
    // Écrite, la demande garde sa place dans l’historique. Un retrait aussi : le refaire est sans risque, alors qu’une pose refaite ferait un doublon.
    if (written !== undefined && typeof first.scene !== 'function') settle(first, first.scene, written, first.kept);
    forget([...written === undefined ? [first] : [], ...others].filter(({ previousId }) => !previousId));
    const outcome = texts[actionOf(first)][written === undefined ? 'dropped' : 'written'];
    // Le retrait a déjà dit ce qui reste.
    if (first.kept && !reason && !others.length) return;
    host.current.notify(reason ?? (others.length ? t('{outcome} Les gestes suivants sont abandonnés aussi.', { outcome }) : outcome));
  }, [forget, mark, settle]);

  /** Rend ce qui retient encore la demande, ou rien quand elle est réglée. */
  const deliver = useCallback(async (current: Attempt<History, Selection>, signal: AbortSignal): Promise<Hold | undefined> => {
    const { boardId, accountId, notify } = host.current;
    const { id, draftScope, previousId } = current;
    if (typeof current.scene === 'function') {
      try { current.scene = await current.scene(); }
      catch (failure) {
        if (!signal.aborted) notify(libraryMessage(failure));
        return;
      }
      if (signal.aborted) return;
    }
    const { scene } = current;
    if (previousId && !await host.current.settled(scene.objects.map(object => object.id))) return 'unsettled';
    if (signal.aborted) return;
    // Un vote, une manche ou un changement de droits a pu commencer pendant ces attentes.
    const allowed = host.current.scope();
    if (!allowed) return 'busy';
    if (allowed !== draftScope) {
      // Retirés puis rendus, les droits ne valent plus pour une demande faite avant.
      notify(current.uncertain ? t('Vos droits sur ce tableau ont changé. Regardez si ce geste est déjà fait avant de le recommencer.')
        : t('Vos droits sur ce tableau ont changé. Recommencez ce geste.'));
      return;
    }
    const body = previousId ? { action: 'undo', id, draftScope, previousId, restored: host.current.restored(scene.objects), ...(scene.objects.length > largeSceneLimits.ordinary && { keepChanged: true }) }
      : { action: 'place', id, draftScope, scene };
    for (let left = 2; left > 0 && !signal.aborted; left -= 1) {
      try {
        const { receipt } = await request<{ receipt?: Receipt }>(`/api/boards/${encodeURIComponent(boardId)}/scene-placements`, signal, 'POST', body,
          { 'X-Canevif-Account': accountId }, scenePatience);
        if (signal.aborted) return;
        if (receipt?.id === id && Number.isSafeInteger(receipt.revision)) {
          const { revision } = receipt;
          current.written = revision;
          current.kept = receipt.kept;
          // Rétablir un geste sur un objet qui n’est pas encore là le ferait échouer, et sortir de l’historique.
          if (host.current.revision < revision) await new Promise<void>(resolve => { arrival.current = { revision, resolve }; });
          settle(current, scene, revision, receipt.kept);
          return;
        }
      } catch (failure) {
        if (signal.aborted) return;
        if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500) {
          notify(failure.message);
          // Une demande peut-être déjà écrite reste en attente : la recommencer sous un autre numéro ferait un doublon.
          // Pendant une mise à jour, un serveur encore ancien ne connaît pas `keepChanged` : l’étape reste, pour deux autres essais.
          const refused = failure.status === 400 && 'keepChanged' in body && current.history ? (unknown.current.get(current.history) ?? 0) + 1 : 0;
          if (refused) unknown.current.set(current.history!, refused);
          if (passing(failure) || refused > 0 && refused < 3) return current.uncertain ? 'unanswered' : undefined;
          forget([current]);
          return;
        }
      }
      current.uncertain = true;
    }
    return 'unanswered';
  }, [forget, settle]);

  const send = useCallback(async () => {
    if (flight.current || !alive.current) return;
    const { signal } = flight.current = new AbortController();
    setProgress(undefined);
    const revoked = () => host.current.access === 'revoked';
    let current: Attempt<History, Selection> | undefined;
    while ((current = queue.current[0])) {
      if (revoked()) return drop(refusals.revoked);
      const action = actionOf(current);
      woken.current = false;
      const slow = window.setTimeout(() => { if (!signal.aborted) setProgress({ action, state: 'sending' }); }, 1000);
      const hold = await deliver(current, signal);
      window.clearTimeout(slow);
      if (signal.aborted) return;
      if (hold && (woken.current || revoked())) continue;
      setProgress(hold && { action, state: hold });
      if (hold) break;
      queue.current.shift();
      mark();
    }
    flight.current = undefined;
  }, [deliver, drop, mark]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      flight.current?.abort();
      flight.current = arrival.current = undefined;
      queue.current = [];
      writing.current = false;
    };
  }, [writing]);
  // Une demande retenue repart dès que l’écriture est de nouveau possible, et s’efface si elle ne l’est plus.
  useEffect(() => {
    if (access !== 'ready' && access !== 'revoked') return;
    // Sans accès, rien n’arrivera plus.
    if (access === 'revoked' && arrival.current) { drop(refusals.revoked); return; }
    woken.current = true;
    void send();
  }, [access, drop, send]);

  /** Vrai si une demande attend sa réponse ; elle repart au besoin, avant tout autre geste d’historique. */
  const resume = useCallback(() => {
    if (!queue.current.length) return false;
    void send();
    return true;
  }, [send]);

  const begin = useCallback((scene: Attempt<History, Selection>['scene'], step: Pick<Attempt<History, Selection>, 'history' | 'previousId' | 'copies'> = {}) => {
    const { access, scope, clock, selection, notify } = host.current;
    const draftScope = scope();
    if (!alive.current) return false;
    if (!draftScope || step.history && step.history.scenePlacement?.draftScope !== draftScope) {
      notify(refusals[draftScope || access !== 'ready' ? access : 'busy']);
      return false;
    }
    queue.current.push({ ...step, id: crypto.randomUUID(), draftScope, scene, selection: selection(),
      order: step.previousId ? clock.historyOrder : ++clock.historyOrder });
    mark();
    // Ce qui s’est dit du geste d’avant ne vaut pas pour celui-ci.
    notify('');
    void send();
    return true;
  }, [mark, send]);

  /** La lecture du contenu fait partie de la pose : elle s’annonce, s’abandonne et retient la page comme elle. */
  const place = useCallback((read: () => Promise<LibraryScene>) => begin(read), [begin]);
  const undo = useCallback((history: History) => begin(history.scenePlacement!.scene, { history, previousId: history.scenePlacement!.id }), [begin]);
  const redo = useCallback((history: History) => {
    const { scene, copies } = repeatedLibraryScene(history.scenePlacement!.scene);
    return begin(scene, { history, copies });
  }, [begin]);
  const abandon = useCallback(() => drop(), [drop]);
  /** Un objet que l’on retire reste à l’écran jusqu’à la réponse du serveur ; il ne se modifie déjà plus. */
  const withdraws = useCallback((id: string) => queue.current.some(({ previousId, scene }) => previousId && typeof scene !== 'function'
    && scene.objects.some(object => object.id === id)), []);
  const held = progress && progress.state !== 'sending';
  const cause = progress && (access === 'offline' || held && access !== 'ready' && access !== 'revoked' ? access : progress.state);
  return { pending, resume, abandon, withdraws, place, undo, redo, progress: progress && cause && {
    message: cause === 'unsettled' ? unsettled : texts[progress.action][cause], retry: Boolean(held && access === 'ready') } };
}
