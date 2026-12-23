import { useSyncExternalStore } from 'react';
import { emojiDrawing, emojiSource, loadEmojiDrawings, withoutDrawing } from './emoji-drawings';
import { emojiId } from './emoji-id';

const listeners = new Set<() => void>();
let failed = false;
const announce = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Charge les dessins de ces émojis pour les `EmojiSign` affichés. */
export function loadEmojiSigns(emojis: readonly string[]) {
  failed = false;
  void loadEmojiDrawings(emojis.map(emojiId), announce).catch(() => { failed = true; announce(); });
}

/** L’émoji tel qu’il se posera ; le signe de la police sert si son dessin manque. */
export default function EmojiSign({ emoji }: { emoji: string }) {
  const id = emojiId(emoji);
  const state = useSyncExternalStore(subscribe, () => emojiDrawing(id) ?? (failed || withoutDrawing(id)));
  return typeof state === 'string' ? <img alt="" className="emoji-sign" data-emoji={emoji} src={emojiSource(state)} draggable={false}/>
    : <span aria-hidden="true">{state ? emoji : ''}</span>;
}
