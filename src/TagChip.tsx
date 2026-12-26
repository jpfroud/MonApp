import type { CSSProperties } from 'react';
import type { BoardTag } from './board-tags';
import { tagChipStyle } from './sticky-tag-badge';
import './tag-chip.css';

/** La même puce dans la liste, dans la bulle de survol et sur le post-it. */
export default function TagChip({ tag }: { tag: BoardTag }) {
  const { fill, ink } = tagChipStyle(tag.color);
  return <span className="tag-chip" style={{ '--tag-fill': fill, '--tag-ink': ink } as CSSProperties}>{tag.label}</span>;
}
