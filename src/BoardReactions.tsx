import { memo, useEffect, useRef, useState } from 'react';
import type { BoardReaction, LiveReactionKind, ReactionKind } from './model';
import { admitReactions, type Admission } from './reaction-flight';
import './board-reactions.css';
import { t } from './i18n/text.ts';

export const reactionChoices = [
  { kind: 'approve', emoji: '👍', label: t('Approuver') },
  { kind: 'love', emoji: '❤️', label: t('J’adore') },
  { kind: 'laugh', emoji: '😄', label: t('Rire') },
  { kind: 'surprise', emoji: '😮', label: t('Surprise') },
  { kind: 'think', emoji: '🤔', label: t('Réfléchir') },
  { kind: 'celebrate', emoji: '🎉', label: t('Célébrer') },
] as const satisfies readonly { kind: ReactionKind; emoji: string; label: string }[];

/** Réactions en direct, dans l’ordre de Mural ; 🤔, déjà utilisé, les suit. */
export const liveReactionChoices = [
  { kind: 'laugh', emoji: '😂', label: t('Rire') },
  { kind: 'surprise', emoji: '😮', label: t('Surprise') },
  { kind: 'approve', emoji: '👍', label: t('Approuver') },
  { kind: 'applaud', emoji: '👏', label: t('Applaudir') },
  { kind: 'love', emoji: '❤️', label: t('J’adore') },
  { kind: 'celebrate', emoji: '🎉', label: t('Célébrer') },
  { kind: 'sad', emoji: '😢', label: t('Tristesse') },
  { kind: 'disapprove', emoji: '👎', label: t('Désapprouver') },
  { kind: 'think', emoji: '🤔', label: t('Réfléchir') },
] as const satisfies readonly { kind: LiveReactionKind; emoji: string; label: string }[];

const byKind = new Map<LiveReactionKind, { emoji: string; label: string }>([...liveReactionChoices.map(choice => [choice.kind, choice] as const),
  ['confetti', { emoji: '🎊', label: t('Confettis') }]]);
const visibleLimit = 3;
type Flying = { key: string; kind: LiveReactionKind; name?: string; style: React.CSSProperties };
function flyingEmojis(reactions: readonly BoardReaction[], admitted: ReadonlyMap<string, Admission>) {
  return reactions.flatMap(({ id, name, kind }) => {
    const { shown = 0, named = false } = admitted.get(id) ?? {};
    // La place vient de l’identifiant : un nouveau dessin ne déplace pas un émoji en vol.
    const seed = Number.parseInt(id.replaceAll('-', '').slice(0, 8), 16) || 0;
    return Array.from({ length: shown }, (_, index): Flying => {
      const spread = (seed + index * 7919) % 1000;
      return { key: `${id}:${index}`, kind, name: named && index === 0 ? name : undefined, style: {
        insetInlineStart: `${30 + spread * .04}%`, animationDelay: `${index * 90}ms`, '--drift': `${(spread * 13) % 120 - 60}px` } as React.CSSProperties };
    });
  });
}

/** Réactions regroupées par personne et par émoji, pour qui préfère moins de mouvement. */
function grouped(reactions: readonly BoardReaction[]) {
  const groups = new Map<string, BoardReaction & { count: number }>();
  for (const reaction of reactions) {
    const key = `${reaction.userId || reaction.name}:${reaction.kind}`;
    const previous = groups.get(key);
    groups.delete(key);
    groups.set(key, { ...reaction, id: previous?.id ?? reaction.id, count: (previous?.count ?? 0) + (reaction.count ?? 1) });
  }
  return [...groups.values()];
}
const announceDelayMs = 240;

/** La liste reste ouverte : des clics rapides font voler autant d’émojis. */
export function ReactionsPicker({ onSend }: { onSend: (kind: LiveReactionKind) => void }) {
  return <div className="reaction-picker">
    {liveReactionChoices.map(({ kind, emoji, label }) => <button
      key={kind}
      type="button"
      className="reaction-choice"
      onClick={() => onSend(kind)}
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
    pending.current = { latest, total: (pending.current?.total ?? 0) + arrivals.reduce((sum, { count = 1 }) => sum + count, 0) };
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      const batch = pending.current;
      pending.current = null;
      timer.current = null;
      if (!batch) return;
      const choice = byKind.get(batch.latest.kind);
      if (!choice) return;
      const detail = t('{name} a réagi avec « {label} ».', { name: batch.latest.name, label: choice.label });
      setAnnouncement({ id: batch.latest.id, text: batch.total === 1 ? detail : t('{total} réactions. {detail}', { total: batch.total, detail }) });
    }, announceDelayMs);
  }, [reactions]);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    observed.current.clear();
  }, []);

  const admitted = useRef(new Map<string, Admission>());
  const groups = grouped(reactions);
  const visible = groups.slice(-visibleLimit).reverse();
  const excess = groups.length - visible.length;
  return <>
    <div className="sr-only board-reactions-status" role="status" aria-atomic="true">
      {announcement && <span key={announcement.id}>{announcement.text}</span>}
    </div>
    {reactions.length > 0 && <div className="board-reaction-flight" aria-hidden="true">
      {flyingEmojis(reactions, admitReactions(reactions, admitted.current)).map(({ key, kind, name, style }) => <span key={key} className="board-reaction-flying" data-flying={kind} style={style}>
        <span className="board-reaction-glyph">{byKind.get(kind)?.emoji}</span>{name && <span className="board-reaction-owner">{name}</span>}</span>)}
    </div>}
    {visible.length > 0 && <ul className="board-reaction-stream" aria-hidden="true">
      {visible.map(({ id, kind, name, count }) => <li key={id} className="board-reaction-badge" data-reaction-kind={kind}>
        <span className="board-reaction-emoji">{byKind.get(kind)?.emoji}</span>
        <span className="board-reaction-name">{name}</span>{count > 1 && <span className="board-reaction-times">×{count}</span>}
      </li>)}
      {excess > 0 && <li className="board-reaction-badge board-reaction-count">+{excess}</li>}
    </ul>}
  </>;
});
