import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { normalizeObjectLink } from '../server/object-link.mjs';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';

type TextLink = { start: number; end: number; href: string; label: string };

export function boardRichTextLinks(text: string, format: BoardLabelTextFormat | null | undefined): TextLink[] {
  const basis = normalizeBoardRichTextLines(text);
  if (format?.label.basis !== basis) return [];
  const links: TextLink[] = [];
  for (const { start, end, link } of format.label.runs ?? []) {
    const href = normalizeObjectLink(link);
    if (!href || start < 0 || end <= start || end > basis.length) continue;
    const previous = links.at(-1);
    if (previous?.href === href && previous.end === start) {
      previous.end = end;
      previous.label = basis.slice(previous.start, end);
    } else {
      links.push({ start, end, href, label: basis.slice(start, end) });
    }
  }
  return links;
}
