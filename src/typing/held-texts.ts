import type { BoardObject, CanvasProps } from '../model';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { createTypingKeeper, watchKeeper } from './kept-typing.ts';

type TextValue = { text: string | null; format: BoardLabelTextFormat | null };
/** Un texte mis en forme, fini sans liaison. `before` : ce que le serveur avait à l’ouverture du champ. */
export type HeldText = { before: TextValue; after: TextValue;
  /** Manches anonymes déjà passées quand il a été écrit ; -1 : son champ en avait manqué une. */
  rounds: number | undefined;
  /** Envoi resté sans réponse : le même repart, pour que le serveur le reconnaisse. */
  submit?: NonNullable<CanvasProps['submitRichText']> };
export type HeldTexts = ReadonlyMap<string, HeldText>;

const same = (a: BoardLabelTextFormat | null, b: BoardLabelTextFormat | null) => a === b || JSON.stringify(a) === JSON.stringify(b);
export const sameHeldValue = (a: TextValue, b: TextValue) => (a.text ?? '') === (b.text ?? '') && same(a.format, b.format);

/** L’objet tel que son auteur vient de l’écrire. */
export const withHeldText = (held: HeldTexts, object: BoardObject): BoardObject => {
  const after = held.get(object.id)?.after;
  return after && (object.text ?? '') !== (after.text ?? '') ? { ...object, text: after.text ?? undefined } : object;
};

/** La file commune ne porte que du texte simple : la mise en forme de ces objets s’ajoute à celle que le serveur connaît. */
export function withHeldFormats(held: HeldTexts, formats: ReadonlyMap<string, BoardLabelTextFormat>) {
  if (!held.size) return formats;
  const shown = new Map(formats);
  for (const [id, { after: { format } }] of held) if (format) shown.set(id, format); else shown.delete(id);
  return shown;
}

/** Garde chacun de ces textes sur l’appareil : la page peut se fermer avant le retour de la liaison. */
export function createHeldKeepers(userId: string, boardId: string, allowed: () => boolean) {
  const kept = new Map<string, { finish: () => void; leave: () => void; keeps: () => boolean; willKeep: () => boolean }>();
  const release = (id: string) => { kept.get(id)?.finish(); kept.delete(id); };
  return {
    /** `replaced` efface la copie d’une page fermée, une fois celle-ci écrite à sa place. */
    keep(objectId: string, { before, after, rounds }: HeldText, replaced?: () => Promise<void>) {
      release(objectId);
      const keeper = createTypingKeeper(userId, boardId, allowed, true);
      const unwatch = watchKeeper(keeper);
      keeper.replaces(replaced);
      keeper.write({ objectId, text: after.text ?? '', base: before.text ?? '', changed: true, format: after.format, savedFormat: before.format, rounds });
      const leave = () => { unwatch(); void keeper.close(); };
      kept.set(objectId, { finish: () => { keeper.finish(); leave(); }, leave, keeps: keeper.keeps, willKeep: keeper.willKeep });
    },
    /** Ce texte est sur l’appareil. */
    keeps: (objectId: string) => kept.get(objectId)?.keeps() ?? false,
    /** Il y est, ou y part. */
    willKeep: (objectId: string) => kept.get(objectId)?.willKeep() ?? false,
    release,
    /** Le tableau se ferme : ce qui n’est pas parti reste sur l’appareil. */
    close() { for (const { leave } of kept.values()) leave(); kept.clear(); },
  };
}
