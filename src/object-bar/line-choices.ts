import { shownTip } from '../../server/drawing-looks.mjs';
import { connectionStyle } from '../connection-line';
import type { BoardObject, LineArrow, LinePattern, LineTip } from '../model';
import { t, tc } from '../i18n/text.ts';

export type LineEndChoice = LineArrow | LineTip;
export type DashChoice = LinePattern | 'spaced';

export const plainEnds: readonly LineEndChoice[] = ['none', 'arrow'];
export const allEnds: readonly LineEndChoice[] = ['none', 'arrow', 'triangle', 'open-triangle', 'circle', 'diamond', 'bar'];
export const endLabels: Record<LineEndChoice, string> = {
  none: t('Sans flèche'), arrow: t('Flèche'), triangle: t('Triangle plein'), 'open-triangle': t('Triangle vide'), circle: t('Cercle'), diamond: t('Losange'), bar: tc('extrémité', 'Trait'),
};
export const plainDashes: readonly DashChoice[] = ['solid', 'dashed', 'dotted'];
export const allDashes: readonly DashChoice[] = ['solid', 'dashed', 'spaced', 'dotted'];
export const dashLabels: Record<DashChoice, string> = { solid: t('Continu'), dashed: t('Tirets'), spaced: t('Tirets espacés'), dotted: t('Pointillé') };

export function endOf(line: BoardObject, end: 'start' | 'finish'): LineEndChoice {
  const style = connectionStyle(line);
  return end === 'start' ? shownTip(line, 'start') ?? style.lineStartArrow : shownTip(line, 'end') ?? style.lineEndArrow;
}

/** Une version précédente montre une flèche à la place d’un bout qu’elle ne connaît pas. */
export function endPatch(line: BoardObject, end: 'start' | 'finish', choice: LineEndChoice) {
  const plain = choice === 'none' || choice === 'arrow';
  const arrow: LineArrow = plain ? choice : 'arrow';
  const tip = plain ? null : choice;
  if (end === 'start') return { lineStartArrow: arrow, ...((tip || line.startTip !== undefined) && { startTip: tip }) };
  return { lineEndArrow: arrow, ...((tip || line.endTip !== undefined) && { endTip: tip }) };
}

export function dashOf(line: BoardObject): DashChoice {
  const { linePattern, dashGap } = connectionStyle(line);
  return linePattern === 'dashed' && dashGap ? 'spaced' : linePattern;
}

export function dashPatch(line: BoardObject, choice: DashChoice) {
  if (choice === 'spaced') return { linePattern: 'dashed' as const, dashGap: 'wide' as const };
  return { linePattern: choice, ...(line.dashGap !== undefined && { dashGap: null }) };
}
