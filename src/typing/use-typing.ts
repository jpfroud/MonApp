import { useEffect, useRef, useState } from 'react';
import { createTypingOverlay, createTypingSender } from './typing-previews';

/** Ce qui s’écrit dans le tableau : ce que tapent les autres, et ce que cette page montre de soi. */
export function useTyping(socket: { current: WebSocket | null }, hidden: () => boolean, awaits: (objectId: string) => boolean) {
  const latest = useRef({ hidden, awaits });
  latest.current = { hidden, awaits };
  const [typing] = useState(() => {
    const received = createTypingOverlay();
    const sender = createTypingSender({ connection: () => {
      const { current } = socket;
      return current?.readyState === WebSocket.OPEN
        ? { waiting: current.bufferedAmount, post: message => current.send(JSON.stringify({ type: 'typing', ...message })) } : undefined;
    }, hidden: () => latest.current.hidden(), awaits: id => latest.current.awaits(id) });
    return { ...received, applyPolicy: sender.applyPolicy, setPrivate: sender.setPrivate, refresh: sender.refresh, close: sender.close,
      control: { overlay: received.overlay, write: sender.write, finish: sender.finish } };
  });
  useEffect(() => () => { typing.close(); typing.clear(); }, [typing]);
  return typing;
}
