import type { BoardRichTextSelectionPatch } from '../board-rich-text-selection';
import { canonicalFillColor, canvasInk, inkOnFill, isAutomaticInk, objectBodyFill } from '../canvas-object-style';
import type { BoardObject } from '../model';
import type { CellLook } from '../table-cell-format';
import { commonLook, formatChosenCells, formatWholeTable, looksOf, withCellFont, type TableTextPatch } from '../table-cells/table-text-format';
import type { TableCellSelection } from '../table-cells/table-cells-model';
import type { TableContentChange } from '../table-structure';
import FontSizeControl, { steppedFontSize } from './FontSizeControl';
import { labelStylePatch } from './label-target';
import { styledTextTarget } from './text-target';
import { AlignControl, TextControls } from './TextControls';
import { t } from '../i18n/text.ts';

type WholePatch = NonNullable<TableContentChange['look']>;
const cellMarks = ['family', 'underline', 'strikethrough'] as const;

/** Texte d’un tableau : les commandes visent les cellules choisies, sinon toutes. */
export default function TableTextControls({ table, selection, busy, update, change }: {
  table: BoardObject;
  selection: TableCellSelection | null;
  busy: boolean;
  /** Réglage du tableau entier. */
  update: (patch: WholePatch) => void;
  change: (next: TableContentChange) => void;
}) {
  const looks = looksOf(table, selection);
  const common = <Key extends keyof CellLook>(key: Key) => commonLook(looks, key);
  // La première ligne est en demi-gras d’office : elle ne compte pas dans le gras du tableau entier.
  const plain = selection ? looks : looks.filter(look => look.weight !== 675);
  const bold = plain.length ? commonLook(plain, 'bold') : table.fontWeight === 'bold';
  const size = common('size'), align = common('align'), color = common('color');

  const whole = (patch: Parameters<typeof formatWholeTable>[1], look: WholePatch) => {
    const next = formatWholeTable(table, patch, look);
    if (next) change(next);
    else update(look);
  };
  const cells = (patch: TableTextPatch | ((look: CellLook) => TableTextPatch)) => change(formatChosenCells(table, selection, patch));
  function apply(patch: BoardRichTextSelectionPatch) {
    // Dans un tableau d’une autre couleur, la cellule garde son encre automatique en clair.
    if (selection && patch.color === null && !isAutomaticInk(table.textColor)) patch = { ...patch, color: canvasInk };
    if (selection || cellMarks.some(mark => patch[mark] !== undefined)) return withCellFont(patch, () => cells(patch as TableTextPatch));
    const { bold, italic, color } = patch;
    whole({ ...(bold !== undefined && { bold }), ...(italic !== undefined && { italic }), ...(color !== undefined && { color }) }, labelStylePatch(patch) as WholePatch);
  }

  return <TextControls ink={canonicalFillColor(!isAutomaticInk(table.textColor) ? table.textColor! : inkOnFill(objectBodyFill(table)))}
    size={<FontSizeControl label={t('Taille du texte')} busy={busy} mixed={size === 'mixed'} {...(size !== 'mixed' && { value: size })}
      change={next => { if (next !== null) { if (selection) cells({ size: next }); else whole({ size: next }, { fontSize: next }); } }}
      {...(size === 'mixed' && { step: (direction: 1 | -1) => cells(look => ({ size: steppedFontSize(look.size, direction) ?? look.size })) })}/>}
    whole={styledTextTarget({ busy, bold, italic: common('italic'), underline: common('underline'), strikethrough: common('strikethrough'),
      family: common('family') ?? '', color: color ?? '', apply })}
    align={<AlignControl busy={busy} value={align === 'mixed' ? null : align} change={textAlign => {
      if (selection) cells({ align: textAlign }); else whole({ align: textAlign }, { textAlign });
    }}/>}/>;
}
