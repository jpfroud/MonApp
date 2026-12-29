import { useCallback, useState, type ComponentProps } from 'react';
import type Canvas from '../Canvas';
import { objectLabel, objectRowLabel } from '../board-panels/ObjectRow';
import { resolveCardMirror } from '../card-mirrors';
import { connectionLineBounds, isConnectionLine } from '../connection-line';
import { t } from '../i18n/text.ts';
import { describeObject, describeSelection, readWhole } from '../keyboard/describe-object.ts';
import type { WalkedKind } from '../keyboard/kind-walk';
import type { BoardObject } from '../model';

type CanvasProps = ComponentProps<typeof Canvas>;

/** Parcours des objets au clavier chez un visiteur : le même que celui des membres, dit par la même zone. */
export function useVisitorReading({ objects, reach, say }: {
  objects: readonly BoardObject[];
  /** Montre et choisit l’objet ; faux si la vue est tenue par quelqu’un d’autre. */
  reach: (id: string, bounds: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>) => boolean;
  say: (text: string) => void;
}) {
  const [walked, setWalked] = useState<WalkedKind>();
  const find = (id?: string) => id ? objects.find(object => object.id === id) : undefined;
  const props: Pick<CanvasProps, 'onNavigateToObject' | 'onAnnounceObject' | 'keyboardKind' | 'onKeyboardKind'> = {
    keyboardKind: walked, onKeyboardKind: setWalked,
    onNavigateToObject: id => {
      const object = find(id);
      if (!object) return false;
      return reach(id, isConnectionLine(object) ? connectionLineBounds(object, new Map(objects.map(item => [item.id, item]))) : object);
    },
    onAnnounceObject: (chosen, spoken) => {
      if (!chosen) { say(spoken?.selection ? describeSelection(spoken.selection) : t('Aucun objet accessible sélectionné.')); return; }
      // Une carte synchronisée ne porte pas son texte : il vient de sa source, si le visiteur la voit.
      const shownObjects = new Map(objects.map(item => [item.id, item]));
      const object = resolveCardMirror(chosen, shownObjects);
      const type = objectLabel(object);
      const shown = objectRowLabel(object);
      const label = shown === type && object.text?.trim() !== type ? undefined : shown;
      const end = (linked?: BoardObject | 'hidden') => linked === 'hidden' ? t('un objet non accessible') : linked && objectRowLabel(resolveCardMirror(linked, shownObjects));
      say(spoken?.whole ? readWhole(object, type, label)
        : describeObject(object, { ...spoken, type, label, ends: spoken?.ends && { from: end(spoken.ends.from), to: end(spoken.ends.to) } }));
    },
  };
  /** Échap revient à tous les objets. Vrai si la touche a servi à cela. */
  const leaveKind = useCallback(() => {
    if (!walked) return false;
    setWalked(undefined);
    say(t('Tous les objets.'));
    return true;
  }, [say, walked]);
  return { props, walked, leaveKind };
}
