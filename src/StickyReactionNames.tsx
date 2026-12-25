import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { reactionChoices } from './BoardReactions';
import type { ApiRequest, StickyReactionCounts, StickyReactionHover } from './model';
import { reactionNameParts, type StickyReaction } from './sticky-reaction-names';
import './sticky-note-reactions.css';

const openDelay = 200;
/** Laisse au pointeur le temps de passer de la réaction à la bulle. */
const closeDelay = 200;
const gap = 4;
const edge = 8;

export interface StickyReactionNamesHandle {
  show: (target: StickyReactionHover | null) => void;
}

const sameReaction = (a: StickyReactionHover | undefined, b: StickyReactionHover) => a?.objectId === b.objectId && a.kind === b.kind;

/** Chaque nom est isolé : un sens d’écriture forcé dans l’un ne déplace ni les suivants, ni le nombre. */
export function ReactionPeople({ reaction, shown }: { reaction: StickyReaction; shown?: number }) {
  return reactionNameParts(reaction, shown).map(({ text, person }, index) => person ? <bdi key={index}>{text}</bdi> : text);
}

/** Bulle qui nomme les personnes d’une réaction survolée sur le canevas. Survoler n’ajoute rien. */
export default function StickyReactionNames({ ref, boardId, accountId, counts, request }: {
  ref: Ref<StickyReactionNamesHandle>;
  boardId: string;
  accountId: string;
  /** Compteurs à l’écran : leur changement fait relire les noms, même si le pointeur ne bouge pas. */
  counts: StickyReactionCounts;
  request: ApiRequest;
}) {
  const [target, setTarget] = useState<StickyReactionHover>();
  const [names, setNames] = useState<{ target: StickyReactionHover; reaction: StickyReaction }>();
  const bubble = useRef<HTMLDivElement>(null);
  const hovered = useRef<StickyReactionHover | undefined>(undefined);
  const closing = useRef(0);
  const { objectId, kind, observedRevision } = target ?? {};
  const totals = objectId === undefined ? undefined : counts.get(objectId);
  const present = totals?.some(item => item.kind === kind);
  const reaction = target && names && present && sameReaction(names.target, target) ? names.reaction : undefined;

  function close() {
    window.clearTimeout(closing.current);
    closing.current = 0;
    setTarget(undefined);
    setNames(undefined);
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
  // Refaite à chaque rendu, elle manquerait au canevas qui annonce la fin du survol pendant ce même rendu.
  }), []);

  useEffect(() => () => window.clearTimeout(closing.current), []);

  useEffect(() => {
    if (!target || !present) return;
    const read = new AbortController();
    const timer = window.setTimeout(() => {
      void request<{ reactions: StickyReaction[] }>(
        `/boards/${encodeURIComponent(boardId)}/sticky-reactions/${encodeURIComponent(target.objectId)}?revision=${target.observedRevision}&names=${target.kind}`,
        'GET', undefined, AbortSignal.any([read.signal, AbortSignal.timeout(8_000)]), { 'X-Canevif-Account': accountId },
      ).then(({ reactions: [reaction] }) => {
        if (!read.signal.aborted) setNames(reaction && { target, reaction });
      }, () => {
        // Sans réponse, rien ne s’affiche, pas même les noms d’avant : le compte reste visible sur le post-it.
        if (!read.signal.aborted) setNames(undefined);
      });
    }, openDelay);
    return () => {
      window.clearTimeout(timer);
      read.abort();
    };
  }, [accountId, boardId, kind, objectId, observedRevision, present, request, totals]);

  useEffect(() => {
    if (!reaction) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [reaction]);

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element || !target) return;
    const { box } = target;
    const { width, height } = element.getBoundingClientRect();
    const below = box.y + box.height + gap;
    const top = below + height <= window.innerHeight - edge ? below : box.y - height - gap;
    element.style.left = `${Math.max(edge, Math.min(box.x + (box.width - width) / 2, window.innerWidth - width - edge))}px`;
    element.style.top = `${Math.max(edge, top)}px`;
  }, [target, reaction]);

  if (!target || !reaction) return null;
  const choice = reactionChoices.find(item => item.kind === target.kind);
  return createPortal(<div ref={bubble} className="sticky-reaction-names" role="tooltip"
    onPointerEnter={() => { window.clearTimeout(closing.current); closing.current = 0; }} onPointerLeave={closeSoon}>
    <span aria-hidden="true">{choice?.emoji}</span> <ReactionPeople reaction={reaction}/>
  </div>, document.body);
}
