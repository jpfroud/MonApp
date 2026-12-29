import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { BoardCellTextFormat, BoardLabelTextFormat, BoardRichTextLabel } from '../server/board-rich-text.mjs';
import type { TableFieldState } from '../server/table-field-data.mjs';
import { BoardRichTextToolbar } from './BoardRichTextToolbar';
import { rebaseBoardRichTextDraft, type DraftEditHint } from './board-rich-text-draft';
import { boardRichTextFontFamily } from './board-rich-text-fonts';
import { normalizeBoardRichTextLines, projectBoardRichTextLine, projectBoardRichTextList } from './board-rich-text-layout';
import { changeBoardRichTextListWithKey, toggleBoardRichTextList } from './board-rich-text-list-edit';
import type { BoardRichTextSelection } from './board-rich-text-selection';
import type { CanvasTextLinkRange } from './model';
import { tableCellLimit } from './table';
import './board-rich-text-editor.css';
import { t, tc } from './i18n/text.ts';

export type TableRichCellCommand = {
  id: string;
  observedRevision: number;
  expectedTableFields: TableFieldState;
  rowId: string;
  columnId: string;
  expectedText: string;
  expectedTextFormat: BoardLabelTextFormat | null;
  text: string;
  textFormat: BoardLabelTextFormat | null;
};

export type TableRichCellIdentity = Pick<TableRichCellCommand, 'rowId' | 'columnId'> & { generation: number };

export type TableEditorRichCells = {
  formats: BoardCellTextFormat | null;
  /** Cellule dont les mots sont rangés avec le tableau : elle se met en forme sur le tableau blanc. */
  ownWords?: (row: number, column: number) => boolean;
  lists?: boolean;
  links?: boolean;
  authorizeLink?: (cell: TableRichCellIdentity, range?: CanvasTextLinkRange) => boolean;
  observedRevision: number;
  scope?: string;
  onDraftChange?: (dirty: boolean) => void;
  save?: (command: TableRichCellCommand, signal: AbortSignal) => Promise<'confirmed' | 'blocked' | 'conflict' | 'retry'>;
};

export type TableRichCellAnchor = Omit<TableRichCellCommand, 'id' | 'text' | 'textFormat'>;

const baseStyle = { fontSize: 13, fontWeight: 400, normalWeight: 400, fontStyle: 'normal', textColor: 'inherit' } as const;
const cellInk = { foreground: '#33495d', background: '#ffffff', surface: '#ffffff' };

export function TableRichCellText({ text, format }: { text: string; format: BoardRichTextLabel }) {
  const source = normalizeBoardRichTextLines(text);
  if (source !== format.basis) return <>{text}</>;
  const paragraphs = projectBoardRichTextList(source, format);
  let start = 0;
  return <>{source.split('\n').map((line, index) => {
    const end = start + line.length;
    const list = paragraphs.get(start);
    const projected = projectBoardRichTextLine(source, format, { start, end }, baseStyle, () => 0);
    start = end + 1;
    return <Fragment key={index}>{index > 0 && '\n'}{list && <span className="table-rich-cell-list-prefix"
      style={{ marginInlineStart: `${list.depth - 1}em` }}>{list.marker ? `${list.marker} ` : '\u00a0'}</span>}{projected?.segments.map(({ start: from, end: to, style }) =>
      <span key={from} style={{ color: style.color, fontWeight: style.fontWeight, fontStyle: style.fontStyle,
        fontFamily: style.family ? boardRichTextFontFamily(style.family) : undefined,
        textDecorationLine: [(style.underline || style.link) && 'underline', style.strikethrough && 'line-through'].filter(Boolean).join(' ') || undefined,
      }}>{source.slice(from, to)}</span>) ?? line}</Fragment>;
  })}</>;
}

type Props = {
  anchor: TableRichCellAnchor;
  address: string;
  save: NonNullable<TableEditorRichCells['save']>;
  onDraftChange?: TableEditorRichCells['onDraftChange'];
  lists: boolean;
  links: boolean;
  locked: boolean;
  canCopy: () => boolean;
  close: () => void;
};

export default function TableRichCellEditor({ anchor, address, save, onDraftChange, lists, links, locked, canCopy, close }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  const active = useRef<AbortController | null>(null);
  const composition = useRef<{ text: string; format: BoardLabelTextFormat | null } | null>(null);
  const beforeInput = useRef<{ start: number; end: number }>(undefined);
  const [text, setText] = useState(anchor.expectedText);
  const [format, setFormat] = useState(anchor.expectedTextFormat);
  const [selection, setSelection] = useState<BoardRichTextSelection>();
  const nextSelection = useRef<BoardRichTextSelection | null>(null);
  const [attempt, setAttempt] = useState<TableRichCellCommand>();
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState('');
  const canEditList = lists && !locked && !attempt && !composing && !conflict;
  const dirty = Boolean(attempt) || text !== anchor.expectedText || JSON.stringify(format) !== JSON.stringify(anchor.expectedTextFormat);

  useLayoutEffect(() => {
    onDraftChange?.(dirty);
    return () => onDraftChange?.(false);
  }, [dirty, onDraftChange]);

  useLayoutEffect(() => {
    const input = field.current!;
    input.focus({ preventScroll: true });
    // Entre deux mots identiques, seule la place du curseur dit lequel vient d’être retiré.
    const remember = () => { if (!composition.current) beforeInput.current = { start: input.selectionStart, end: input.selectionEnd }; };
    input.addEventListener('beforeinput', remember);
    return () => { input.removeEventListener('beforeinput', remember); active.current?.abort(); };
  }, []);

  useLayoutEffect(() => {
    const range = nextSelection.current;
    if (!range) return;
    nextSelection.current = null;
    field.current?.setSelectionRange(range.start, range.end);
  });

  function applyList(result: ReturnType<typeof changeBoardRichTextListWithKey>) {
    if (!result) return false;
    if (!result.ok || result.value.length > tableCellLimit) {
      setError(!result.ok && result.reason === 'depth' ? t('Une liste accepte jusqu’à trois niveaux.')
        : t('Cette liste dépasse les limites de la cellule.'));
      return true;
    }
    nextSelection.current = result.selection;
    setText(result.value);
    setFormat(result.format);
    setSelection(result.selection);
    setError('full' in result ? t('La liste est pleine\u00a0: la ligne suivante est hors de la liste.') : '');
    return true;
  }

  function resizeFormatting(next: string, before: { text: string; format: BoardLabelTextFormat | null }, hint?: DraftEditHint) {
    const rebased = rebaseBoardRichTextDraft(before.text, next, before.format, hint);
    if (!rebased.ok) {
      setText(before.text);
      setFormat(before.format);
      setError(t('Cette saisie ne peut pas conserver la mise en forme de la cellule.'));
      return;
    }
    setText(next);
    setFormat(rebased.format);
    setError('');
  }

  async function finish() {
    if (active.current || locked || conflict || composition.current) return;
    if (!dirty) {
      close();
      return;
    }
    const command = attempt ?? { ...anchor, id: crypto.randomUUID(), text, textFormat: format };
    const task = new AbortController();
    active.current = task;
    setAttempt(command);
    setSaving(true);
    setError('');
    let result: Awaited<ReturnType<Props['save']>>;
    try { result = await save(command, task.signal); }
    catch { result = 'retry'; }
    if (task.signal.aborted) return;
    active.current = null;
    setSaving(false);
    if (result === 'confirmed') close();
    else if (result === 'blocked') {
      setAttempt(undefined);
      setError(t('La cellule est temporairement indisponible. Réessayez lorsque son édition redevient possible.'));
    } else if (result === 'conflict') {
      setConflict(true);
      setError(canCopy() ? t('La cellule a changé. Vous pouvez copier votre brouillon avant de le fermer.')
        : t('La cellule ou ses droits ont changé. Fermez le brouillon pour relire la grille.'));
    } else setError(t('La confirmation est indisponible. Réessayez pour confirmer la même modification.'));
  }

  return <section className="table-rich-cell-editor" aria-label={t('Mise en forme de la cellule {address}', { address })}
    onCopy={event => { if (!canCopy()) event.preventDefault(); }}
    onCut={event => { if (!canCopy()) event.preventDefault(); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || composition.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (!saving) close();
    }}>
    <label>{t('Cellule {name}', { name: address })}<textarea ref={field} rows={3} maxLength={tableCellLimit} value={text} readOnly={locked || Boolean(attempt)}
      onSelect={event => setSelection({ start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })}
      onKeyDown={event => {
        const { key, currentTarget, nativeEvent } = event;
        if (!canEditList || nativeEvent.isComposing || composition.current || event.ctrlKey || event.metaKey || event.altKey
          || (key !== 'Enter' && key !== 'Tab' && key !== ' ' && key !== 'Backspace')) return;
        const range = { start: currentTarget.selectionStart, end: currentTarget.selectionEnd };
        const change = changeBoardRichTextListWithKey(text, format, range, key, event.shiftKey);
        if (applyList(change) && (key !== 'Tab' || change?.ok)) event.preventDefault();
      }}
      onCompositionStart={() => {
        composition.current = { text, format };
        setComposing(true);
      }}
      onCompositionEnd={event => {
        const before = composition.current;
        composition.current = null;
        setComposing(false);
        if (before) resizeFormatting(event.currentTarget.value, before);
      }}
      onChange={event => {
        const value = event.currentTarget.value;
        if (composition.current) setText(value);
        else resizeFormatting(value, { text, format }, beforeInput.current && { before: beforeInput.current, caret: event.currentTarget.selectionEnd });
        beforeInput.current = undefined;
      }}/></label>
    {format && !composing && <div className="table-rich-cell-preview" aria-label={t('Aperçu de la cellule')}>
      <TableRichCellText text={text} format={format.label}/>
    </div>}
    <BoardRichTextToolbar selection={selection} text={text} format={format} textInk={cellInk} disabled={locked || saving || conflict}
      listEnabled={lists} onListChange={kind => {
        const input = field.current;
        if (!input || !canEditList || composition.current) return;
        const range = { start: input.selectionStart, end: input.selectionEnd };
        if (applyList(toggleBoardRichTextList(text, format, range, kind))) input.focus({ preventScroll: true });
      }}
      onLinkChange={links ? (previous, next) => {
        if (locked || attempt || conflict || composition.current || previous.text !== text || previous.format !== format) return false;
        setFormat(next);
        setError('');
        return true;
      } : undefined}
      styleDisabled={Boolean(attempt) || composing} onChange={next => {
        if (composition.current || attempt) return;
        setFormat(next);
        setError('');
      }} onFinish={() => void finish()} finishLabel={attempt && !saving && !conflict ? t('Réessayer') : tc('saisie', 'Terminer')}/>
    <div className="table-rich-cell-controls">
      {format && <button className="text-button" type="button" disabled={locked || Boolean(attempt) || composing}
        onClick={() => { if (!composition.current) { setFormat(null); setError(''); } }}>{t('Retirer la mise en forme de la cellule')}</button>}
      <button className="text-button" type="button" disabled={saving} onClick={close}>{conflict ? t('Fermer') : t('Annuler')}</button>
    </div>
    {saving && <p className="field-hint" role="status">{t('Confirmation de la cellule…')}</p>}
    {locked && <p className="field-hint" role="status">{t('La grille est verrouillée. Le brouillon reste ouvert.')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
