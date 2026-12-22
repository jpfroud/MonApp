import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type SetStateAction } from 'react';
import { CommandQueue, type CommandEnvironment, type DropReason, type QueuedCommand } from './command-queue';

export const dropNotices: Record<DropReason, string> = {
  late: 'Commande non appliquée : un texte ou un enregistrement précédent reste à terminer. Réessayez ensuite.',
  selection: 'Commande non appliquée : la sélection a changé entre-temps.',
  context: 'Commande non appliquée : l’accès ou le mode du tableau a changé entre-temps.',
  object: 'Commande non appliquée : une autre personne a modifié cet objet entre-temps.',
  refused: 'Annulation sans effet : l’action visée n’a pas été enregistrée.',
};

/** Une file par tableau ouvert. Elle lit l’environnement du dernier rendu affiché, et avance après chacun. */
export function useCommandQueue(environment: CommandEnvironment) {
  const [queue] = useState(() => new CommandQueue(environment));
  useLayoutEffect(() => { queue.environment = environment; });
  useSyncExternalStore(queue.subscribe, () => queue.version);
  // Après tous les effets de ce rendu : un nettoyage qui suivrait effacerait ce que la commande vient de poser.
  useEffect(() => { queueMicrotask(() => queue.advance()); });
  useEffect(() => () => queue.dispose(), [queue]);
  return queue;
}

/**
 * Commande qui passe par la file. Partie tout de suite, elle est celle que la personne a vue en appuyant ; retenue, sa condition et sa
 * fonction sont celles du dernier rendu affiché, sa cible reste celle de la demande.
 */
export function useQueued<Args extends unknown[]>(queue: CommandQueue, run: (...args: Args) => unknown,
  rule: (...args: NoInfer<Args>) => Omit<QueuedCommand, 'run'>) {
  const latest = useRef({ run, rule });
  useLayoutEffect(() => { latest.current = { run, rule }; });
  return useCallback((...args: Args) => {
    let waited = false;
    queue.request({ ...latest.current.rule(...args), ready: step => latest.current.rule(...args).ready(step),
      run: () => { (waited ? latest.current.run : run)(...args); } });
    waited = true;
  }, [queue, run]);
}

/** État dont on sait s’il est déjà affiché : entre un changement et son rendu, une commande partirait de l’ancienne valeur. */
export function useShownState<T>(initial: T) {
  const [{ value, change }, set] = useState({ value: initial, change: 0 });
  const last = useRef(0);
  const update = useCallback((next: SetStateAction<T>) => {
    const change = ++last.current;
    set(current => ({ value: next instanceof Function ? next(current.value) : next, change }));
  }, []);
  return [value, update, () => last.current === change] as const;
}
