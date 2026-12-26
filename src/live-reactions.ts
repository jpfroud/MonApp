import { useEffect, useMemo, useRef } from 'react';
import type { LiveReactionKind } from './model';

export type ReactionMessage = { kind: LiveReactionKind; count?: number };
const interval = 250;
const burst = 8;
const firstServerInterval = 800;
const confettiInterval = 3_000;

/**
 * Réunit les clics rapides : le premier part aussitôt, les suivants partent ensemble au rythme du serveur.
 * Un serveur plus ancien ne reçoit qu’un émoji à la fois ; `press` rend alors faux si le clic vient trop tôt.
 */
export function createReactionSender(send: (message: ReactionMessage) => void, bursts: boolean) {
  const waiting = new Map<LiveReactionKind, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sentAt = -Infinity;
  let confettiAt = -Infinity;
  function flush() {
    timer = undefined;
    const [next] = waiting;
    if (!next) return;
    const [kind, count] = next;
    waiting.delete(kind);
    sentAt = performance.now();
    send({ kind, ...(count > 1 && { count: Math.min(burst, count) }) });
    if (waiting.size) timer = setTimeout(flush, interval);
  }
  return {
    press(kind: LiveReactionKind) {
      const now = performance.now();
      if (kind === 'confetti') {
        if (now - confettiAt < confettiInterval) return true;
        confettiAt = now;
      }
      if (!bursts) {
        if (now - sentAt < firstServerInterval) return false;
        sentAt = now;
        send({ kind: kind === 'confetti' ? 'celebrate' : kind });
        return true;
      }
      waiting.set(kind, kind === 'confetti' ? 1 : (waiting.get(kind) ?? 0) + 1);
      if (!timer) {
        const delay = interval - (now - sentAt);
        if (delay <= 0) flush(); else timer = setTimeout(flush, delay);
      }
      return true;
    },
    stop() { clearTimeout(timer); timer = undefined; waiting.clear(); },
  };
}

export function useReactionSender(send: (message: ReactionMessage) => void, bursts: boolean) {
  const latest = useRef(send);
  latest.current = send;
  const sender = useMemo(() => createReactionSender(message => latest.current(message), bursts), [bursts]);
  useEffect(() => () => sender.stop(), [sender]);
  return sender;
}
