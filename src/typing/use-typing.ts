import { useEffect, useRef, useState } from 'react';
import { createTypingKeeper, watchKeeper } from './kept-typing';
import { createTypingOverlay, createTypingSender, type TypingPlace } from './typing-previews';

/** Ce qui s’écrit dans le tableau : ce que tapent les autres, et ce que cette page montre de soi. */
export function useTyping(socket: { current: WebSocket | null }, hidden: () => boolean, awaits: (objectId: string) => boolean,
  kept: { userId: string; boardId: string; allowed: () => boolean }, painting: () => () => boolean) {
  const latest = useRef({ hidden, awaits, kept, painting });
  latest.current = { hidden, awaits, kept, painting };
  const [typing] = useState(() => {
    const received = createTypingOverlay(() => latest.current.painting());
    const sender = createTypingSender({ connection: () => {
      const { current } = socket;
      return current?.readyState === WebSocket.OPEN
        ? { waiting: current.bufferedAmount, post: message => current.send(JSON.stringify({ type: 'typing', ...message })) } : undefined;
    }, hidden: () => latest.current.hidden(), awaits: id => latest.current.awaits(id) });
    const keeper = createTypingKeeper(kept.userId, kept.boardId, id => latest.current.kept.allowed() && !sender.sealed(id));
    return { ...received, keeper, applyPolicy: sender.applyPolicy,
      setPrivate: (active: boolean) => { sender.setPrivate(active); keeper.setPrivate(active); }, refresh: sender.refresh, close: sender.close,
      control: { overlay: received.overlay, write: (place: TypingPlace) => { sender.write(place); keeper.write(place); },
        finish: () => { sender.finish(); keeper.finish(); } } };
  });
  useEffect(() => {
    const unwatch = watchKeeper(typing.keeper);
    return () => {
      unwatch();
      void typing.keeper.close();
      typing.close();
      typing.clear();
    };
  }, [typing]);
  return typing;
}
