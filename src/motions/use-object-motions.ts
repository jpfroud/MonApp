import { useEffect, useRef, useState } from 'react';
import type { BoardObject } from '../model';
import { createMotionSender, type MotionSender } from './motion-sender';
import { createMotionOverlay, type MotionOverlay } from './object-motions';

export type MotionControl = MotionSender & { overlay: MotionOverlay };

/** Ce qui bouge dans le tableau : ce que déplacent les autres, et ce que cette page montre de ses gestes. */
export function useObjectMotions(socket: { current: WebSocket | null }, page: { awaits: (ids: readonly string[]) => boolean; current: (id: string) => BoardObject | undefined;
  /** De quoi savoir, plus tard, si cette page a peint tout ce qu’elle a reçu jusqu’ici. */ painting: () => () => boolean }) {
  const latest = useRef(page);
  latest.current = page;
  const [motions] = useState(() => {
    let supported = false;
    let paused = false;
    const sender = createMotionSender({
      ready: () => supported && !paused && socket.current?.readyState === WebSocket.OPEN,
      // Sur une liaison lente, le geste cède la place aux modifications.
      busy: () => (socket.current?.bufferedAmount ?? 0) > 4096,
      send: message => socket.current?.send(JSON.stringify({ type: 'object-motion', ...message })),
      awaits: ids => latest.current.awaits(ids),
      current: id => latest.current.current(id),
    });
    const received = createMotionOverlay(sender.isOwn, undefined, () => latest.current.painting());
    return { ...received, close: sender.close,
      /** Le serveur l’annonce à chaque état complet du tableau ; faux dès que la liaison tombe. */
      setSupported(value: boolean) {
        supported = value;
        sender.restart();
      },
      /** Rien ne se montre pendant une manche privée. */
      setPrivate(active: boolean) { paused = active; if (!active) sender.restart(); },
      control: { overlay: received.overlay, follow: sender.follow, finish: sender.finish } as MotionControl };
  });
  useEffect(() => () => { motions.close(); motions.clear(); }, [motions]);
  return motions;
}
