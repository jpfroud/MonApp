import { useEffect, useRef, type RefObject } from 'react';
import type { BoardObject, CanvasPlacementSurface } from '../model';
import type { KeptText, TypingKeeper } from './kept-typing';
import { t } from '../i18n/text.ts';

const retryInterval = 100;
const retryLimit = 10_000;
const forgetDelay = 2000;
/** `gone` : son auteur a supprimé l’objet. `later` : il ne peut pas écrire en ce moment. */
export type HeldAgain = 'held' | 'gone' | 'later' | 'refused';
const notices = {
  changed: t('La page s’est fermée pendant votre saisie, et cet objet a changé depuis.'),
  missing: t('La page s’est fermée pendant votre saisie, et cet objet n’est plus là.'),
  closed: t('La page s’est fermée pendant votre saisie, et ce texte ne peut pas reprendre à sa place.'),
  private: t('La page s’est fermée pendant votre saisie, et un mode privé est en cours.'),
};

/** À l’ouverture du tableau, une saisie interrompue reprend dans son champ, ou se propose à la copie si sa place n’est plus la même. */
export function useResumedTyping({ keeper, ready, ...board }: {
  keeper: TypingKeeper;
  /** Le tableau est à jour, et l’on sait si cette personne peut y écrire. */
  ready: boolean;
  find: (id: string) => BoardObject | undefined;
  isPrivate: () => boolean;
  placement: RefObject<CanvasPlacementSurface | null>;
  /** Montre le texte à copier ; `forget` l’efface de l’appareil une fois la fenêtre fermée. */
  giveBack: (text: string, reason: string, forget: () => Promise<void>) => void;
  resumed: () => void;
  /** Un texte fini sans liaison reprend son attente. */
  holdAgain: (kept: KeptText) => HeldAgain;
}) {
  const latest = useRef(board);
  latest.current = board;
  const started = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    void (async () => {
      const found = await keeper.read();
      const latestTyping = found.filter(({ kept }) => !kept.held).at(-1);
      for (const entry of found) {
        const { kept, forget } = entry;
        if (!alive.current) return;
        if (!kept.text.trim() && !kept.base) await forget();
        else await settle(kept, forget, entry === latestTyping);
      }
    })().catch(() => { /* Sans clé ou sans stockage, rien n’est rendu et rien n’est effacé. */ });

    async function settle(kept: KeptText, forget: () => Promise<void>, last: boolean) {
      const give = (reason: keyof typeof notices) => latest.current.giveBack(kept.text, notices[reason], forget);
      for (let waited = 0; ; waited += retryInterval) {
        if (!alive.current) return;
        const { find, isPrivate, placement } = latest.current;
        const object = find(kept.objectId);
        if (kept.held && object && isPrivate()) return give('private');
        if (kept.held) {
          const answer = latest.current.holdAgain(kept);
          if (answer === 'gone') return forget();
          if (answer === 'later' && waited < retryLimit) {
            await new Promise(resolve => { window.setTimeout(resolve, retryInterval); });
            continue;
          }
          if (answer !== 'held') return give(object ? 'closed' : 'missing');
          // La nouvelle page l’écrit d’abord à son tour sur l’appareil. S’il est déjà parti, le relire ne change rien.
          window.setTimeout(() => void forget().catch(() => {}), forgetDelay);
          return;
        }
        if (!object) return give('missing');
        if (!kept.cell && object.text === kept.text) return forget();
        if (isPrivate()) return give('private');
        if (kept.cell || !last) return give('closed');
        if ((object.text ?? '') !== kept.base) return give('changed');
        const opened = placement.current?.resumeText(kept.objectId, kept.text, kept);
        if (opened) {
          // La saisie rouverte est aussitôt gardée de nouveau : l’ancienne s’efface après, jamais si le champ n’a pas pu s’ouvrir.
          keeper.replaces(forget);
          return latest.current.resumed();
        }
        if (opened === false || waited >= retryLimit) return give('closed');
        await new Promise(resolve => { window.setTimeout(resolve, retryInterval); });
      }
    }
  }, [ready, keeper]);
}
