import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { reactionChoices } from './BoardReactions';
import type { ApiRequest, StickyReactionHover } from './model';
import { reactionNames, type StickyReaction } from './sticky-reaction-names';
import './sticky-note-reactions.css';

const openDelay = 200;
/** Laisse au pointeur le temps de passer de la réaction à la bulle. */
const closeDelay = 200;
const gap = 4;
const edge = 8;

export interface StickyReactionNamesHandle {
  show: (target: StickyReactionHover | null) => void;
}

const sameReaction = (a: StickyReactionHover | undefined, b: StickyReactionHover) =>
  a?.objectId === b.objectId && a.kind === b.kind && a.count === b.count;

/** Bulle qui nomme les personnes d’une réaction survolée sur le canevas. Survoler n’ajoute rien. */
export default function StickyReactionNames({ ref, boardId, accountId, request }: {
  ref: Ref<StickyReactionNamesHandle>;
  boardId: string;
  accountId: string;
  request: ApiRequest;
}) {
  const [target, setTarget] = useState<StickyReactionHover>();
  const [names, setNames] = useState<{ target: StickyReactionHover; text: string }>();
  const bubble = useRef<HTMLDivElement>(null);
  const hovered = useRef<StickyReactionHover | undefined>(undefined);
  const closing = useRef(0);
  const text = target && names && sameReaction(names.target, target) ? names.text : '';
  const { objectId, kind, count, observedRevision } = target ?? {};

  function close() {
    window.clearTimeout(closing.current);
    closing.current = 0;
    setTarget(undefined);
  }
  function closeSoon() {
    if (!closing.current) closing.current = window.setTimeout(close, closeDelay);
  }

  useImperativeHandle(ref, () => ({
    show(next) {
      if (!next) {
        if (hovered.current) closeSoon();
        hovered.current = undefined;
        return;
      }
      window.clearTimeout(closing.current);
      closing.current = 0;
      // Fermée par Échap, la bulle ne revient qu’à un nouveau survol.
      if (sameReaction(hovered.current, next)) {
        setTarget(current => current && (current.box.x !== next.box.x || current.box.y !== next.box.y) ? next : current);
        return;
      }
      hovered.current = next;
      setTarget(next);
    },
  }));

  useEffect(() => () => window.clearTimeout(closing.current), []);

  useEffect(() => {
    if (!target) return;
    const read = new AbortController();
    const timer = window.setTimeout(() => {
      void request<{ reactions: StickyReaction[] }>(
        `/boards/${encodeURIComponent(boardId)}/sticky-reactions/${encodeURIComponent(target.objectId)}?revision=${target.observedRevision}&names=1`,
        'GET', undefined, AbortSignal.any([read.signal, AbortSignal.timeout(8_000)]), { 'X-MonApp-Account': accountId },
      ).then(({ reactions }) => {
        const reaction = reactions.find(item => item.kind === target.kind);
        if (!read.signal.aborted && reaction) setNames({ target, text: reactionNames(reaction) });
      }, () => { /* Un survol sans réponse n’affiche rien : le compte reste visible sur le post-it. */ });
    }, openDelay);
    return () => {
      window.clearTimeout(timer);
      read.abort();
    };
  }, [accountId, boardId, count, kind, objectId, observedRevision, request]);

  useEffect(() => {
    if (!text) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [text]);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element || !target) return;
    const { box } = target;
    const { width, height } = element.getBoundingClientRect();
    const below = box.y + box.height + gap;
    const top = below + height <= window.innerHeight - edge ? below : box.y - height - gap;
    element.style.left = `${Math.max(edge, Math.min(box.x + (box.width - width) / 2, window.innerWidth - width - edge))}px`;
    element.style.top = `${Math.max(edge, top)}px`;
  }, [target, text]);

  if (!target || !text) return null;
  const choice = reactionChoices.find(item => item.kind === target.kind);
  return createPortal(<div ref={bubble} className="sticky-reaction-names" role="tooltip"
    onPointerEnter={() => { window.clearTimeout(closing.current); closing.current = 0; }} onPointerLeave={closeSoon}>
    <span aria-hidden="true">{choice?.emoji}</span> {text}
  </div>, document.body);
}
