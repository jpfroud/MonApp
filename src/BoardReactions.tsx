import { memo, useEffect, useRef, useState } from 'react';
import type { BoardReaction, ReactionKind } from './model';
import './board-reactions.css';

export const reactionChoices = [
  { kind: 'approve', emoji: '👍', label: 'Approuver' },
  { kind: 'love', emoji: '❤️', label: 'J’adore' },
  { kind: 'laugh', emoji: '😄', label: 'Rire' },
  { kind: 'surprise', emoji: '😮', label: 'Surprise' },
  { kind: 'think', emoji: '🤔', label: 'Réfléchir' },
  { kind: 'celebrate', emoji: '🎉', label: 'Célébrer' },
] as const satisfies readonly { kind: ReactionKind; emoji: string; label: string }[];

const byKind = new Map<ReactionKind, typeof reactionChoices[number]>(reactionChoices.map(choice => [choice.kind, choice]));
const visibleLimit = 3;
const announceDelayMs = 240;

export function ReactionsPicker({ onSend, close }: {
  onSend: (kind: ReactionKind) => void | boolean;
  close: () => void;
}) {
  return <div className="reaction-picker">
    {reactionChoices.map(({ kind, emoji, label }) => <button
      key={kind}
      type="button"
      className="reaction-choice"
      onClick={() => { if (onSend(kind) !== false) close(); }}
    >
      <span className="reaction-choice-emoji" aria-hidden="true">{emoji}</span>
      <span>{label}</span>
    </button>)}
  </div>;
}

export default memo(function BoardReactions({ reactions }: { reactions: readonly BoardReaction[] }) {
  const observed = useRef(new Set<string>());
  const pending = useRef<{ latest: BoardReaction; total: number } | null>(null);
  const timer = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    const arrivals = reactions.filter(reaction => !observed.current.has(reaction.id));
    observed.current = new Set(reactions.map(reaction => reaction.id));
    if (!reactions.length) {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      setAnnouncement(null);
      return;
    }
    const latest = arrivals.at(-1);
    if (!latest) return;
    pending.current = { latest, total: (pending.current?.total ?? 0) + arrivals.length };
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      const batch = pending.current;
      pending.current = null;
      timer.current = null;
      if (!batch) return;
      const choice = byKind.get(batch.latest.kind);
      if (!choice) return;
      const detail = `${batch.latest.name} a réagi avec « ${choice.label} ».`;
      setAnnouncement({ id: batch.latest.id, text: batch.total === 1 ? detail : `${batch.total} réactions. ${detail}` });
    }, announceDelayMs);
  }, [reactions]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    observed.current.clear();
  }, []);

  const visible = reactions.slice(-visibleLimit).reverse();
  const excess = reactions.length - visible.length;
  return <>
    <div className="sr-only board-reactions-status" role="status" aria-atomic="true">
      {announcement && <span key={announcement.id}>{announcement.text}</span>}
    </div>
    {visible.length > 0 && <ul className="board-reaction-stream" aria-hidden="true">
      {visible.map(({ id, kind, name }) => <li key={id} className="board-reaction-badge" data-reaction-kind={kind}>
        <span className="board-reaction-emoji">{byKind.get(kind)?.emoji}</span>
        <span className="board-reaction-name">{name}</span>
      </li>)}
      {excess > 0 && <li className="board-reaction-badge board-reaction-count">+{excess}</li>}
    </ul>}
  </>;
});
