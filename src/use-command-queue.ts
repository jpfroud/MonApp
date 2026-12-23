import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type SetStateAction } from 'react';
import { CommandQueue, type CommandEnvironment, type DropReason, type QueuedCommand } from './command-queue';

export const dropNotices: Record<DropReason, string> = {
  late: 'Commande non appliquée : un texte ou un enregistrement précédent reste à terminer. Réessayez ensuite.',
  selection: 'Commande non appliquée : la sélection a changé entre-temps.',
  context: 'Commande non appliquée : l’accès ou le mode du tableau a changé entre-temps.',
  object: 'Commande non appliquée : une autre personne a modifié cet objet entre-temps.',
  refused: 'Annulation sans effet : l’action visée n’a pas été enregistrée.',
  unrestored: 'Rétablissement sans effet : l’annulation visée n’a pas été enregistrée.',
  unable: 'Commande non appliquée : l’état du tableau ne la permet plus.',
};

/** Un texte saisi qui n’a pas pu partir. */
export const unsavedTextNotice = (reason: DropReason) => dropNotices[reason].replace('Commande non appliquée', 'Texte non enregistré').replace('ne la permet', 'ne le permet');

/** Un texte saisi, déjà parti, que le serveur refuse. */
export const refusedTextNotice = (message: string, code: string) => code === 'text_changed' ? unsavedTextNotice('object')
  : `Texte non enregistré : ${message.charAt(0).toLowerCase()}${message.slice(1)}`;

/** Une file par tableau ouvert. Elle lit l’environnement du dernier rendu affiché, et avance après chacun. */
export function useCommandQueue(environment: CommandEnvironment) {
  const [queue] = useState(() => new CommandQueue(environment));
  const drawing = useRef({ render: 0, settled: 0 });
  useLayoutEffect(() => {
    drawing.current.render++;
    queue.environment = { ...environment, fresh: () => drawing.current.settled === drawing.current.render && environment.fresh() };
    queue.look(true);
  });
  useSyncExternalStore(queue.subscribe, () => queue.version);
  // Après tous les effets de ce rendu : ils peuvent encore changer la sélection, ou effacer ce qu’une commande vient de poser.
  useEffect(() => {
    const { render } = drawing.current;
    queueMicrotask(() => {
      drawing.current.settled = render;
      queue.advance();
    });
  });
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
      run: () => (waited ? latest.current.run : run)(...args) });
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
