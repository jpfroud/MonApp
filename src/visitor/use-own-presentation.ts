import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getApiError, type BoardObject } from '../model';
import type { CoveredView } from '../outline/covers';
import { stepLabel } from '../outline/step-label';
import { t } from '../i18n/text.ts';

type Deck = { plan: boolean; steps: { id: string }[] };

/**
 * Présentation qu’un visiteur lance pour lui-même : elle ne quitte pas son écran. Le serveur donne les étapes à chaque départ, sans
 * celles qui sont masquées ; une étape masquée ou supprimée ensuite en sort aussitôt.
 */
export function useOwnPresentation({ linkId, scope, scene, covered, stopped, say }: {
  linkId: string | undefined;
  scope: string | undefined;
  scene: readonly BoardObject[];
  covered: CoveredView;
  /** Mode privé, lien changé : la présentation s’arrête. */
  stopped: boolean;
  say: (text: string) => void;
}) {
  const [deck, setDeck] = useState<Deck>();
  const [currentId, setCurrentId] = useState('');
  const asked = useRef<AbortController>(undefined);
  const stop = useCallback(() => {
    asked.current?.abort();
    setDeck(undefined);
  }, []);
  useEffect(() => { if (stopped) stop(); }, [stop, stopped]);
  useEffect(() => () => asked.current?.abort(), []);

  /** `ready` : relu après la réponse, car une présentation commune a pu commencer entre-temps. */
  async function start(ready: () => boolean) {
    if (!linkId || !scope) return;
    asked.current?.abort();
    const controller = asked.current = new AbortController();
    try {
      const response = await fetch('/api/visitors/presentation', { cache: 'no-store', credentials: 'same-origin',
        headers: { 'X-Canevif-Visit': linkId, 'X-Canevif-Visit-Scope': scope }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]) });
      const data: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !data) return say(getApiError(data, t('La présentation est momentanément indisponible.')));
      if (!ready()) return;
      setCurrentId('');
      setDeck(data as Deck);
    } catch { if (!controller.signal.aborted) say(t('La présentation est momentanément indisponible.')); }
  }

  const steps = useMemo(() => {
    if (!deck) return;
    const byId = new Map(scene.map(object => [object.id, object]));
    return deck.steps.flatMap(({ id }) => {
      const note = covered.hidden.has(id) ? undefined : byId.get(id);
      return note ? [{ note, title: stepLabel({ note }, false) }] : [];
    });
  }, [covered, deck, scene]);
  return { shown: steps && { frames: steps.map(({ note }) => note), titles: deck?.plan ? new Map(steps.map(({ note, title }) => [note.id, title])) : undefined },
    currentId, setCurrentId, start, stop };
}
