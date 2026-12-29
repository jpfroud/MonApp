import { Plus } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { secretLink } from '../links/link-card';
import { LinkWarningDialog } from '../links/ObjectLinks';
import { completeWebAddress, siteOf, splitWebAddresses } from '../links/web-address';
import { parseTableText, type TableRows } from '../table';
import { followCell, type TableStyle } from '../table-style';
import { wholeDay } from '../typed-day.ts';
import { checkedCell, choiceOf, columnOptions, isCheckValue, multiValues, numberOf, viewGroup } from './dynamic-table';
import type { ColumnKind, ColumnOption, DynamicColumn, TableView } from './dynamic-table-style';
import { shownDate } from './shown-date';
import { groupLimit, shownColumns, viewGroups } from './table-views';
import { t } from '../i18n/text.ts';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { boardRichTextFontFamily } from '../board-rich-text-fonts';
import { normalizeBoardRichTextLines } from '../board-rich-text-layout';
import type { TableWords } from '../table-cells/table-words';
import { bulletTyped, nextBullet } from '../table-cells/cell-bullets';

/** `base` : contenu du tableau quand le geste a commencé ; il désigne la ligne même si quelqu’un trie ou en ajoute. `before` : valeur que la personne vient d’y mettre, pas encore affichée. `typed` : texte à rendre si l’écriture est refusée. */
export type WriteCell = (row: number, column: number, value: string, from: { base: string | undefined; before?: string; typed?: string }) => void;
/** Le type et le nom de la colonne sont ceux de l’ouverture : elle peut bouger ou disparaître pendant la saisie. */
interface Draft { row: number; column: number; kind: ColumnKind; label: string; base: string | undefined; before: string; own?: string; value: string }

/** Vue « Tableau » ajoutée : ses lignes et ses colonnes à elle, dans le cadre du tableau, qui garde sa taille pour tout le monde. */
export default function TableGrid({ name, text, rows, style, view, people, editable, tab, write, add, words }: {
  words?: TableWords; name: string; text: string | undefined; rows: TableRows; style: TableStyle; view: TableView; people: readonly string[]; editable: boolean; tab: number; write: WriteCell; add: (group: number | undefined, value: string) => void;
}) {
  const group = viewGroup(style.dynamic!, view, rows[0].length);
  const columns = shownColumns(view, rows[0].length), kinds = style.dynamic!.columns;
  const options = useMemo(() => columns.map(column => kinds[column]?.kind === 'choice' || kinds[column]?.kind === 'multi' ? columnOptions(rows, column, kinds[column]) : []), [rows, style, view]);
  const groups = useMemo(() => viewGroups(rows, style, view, group), [rows, style, view, group]), label = (column: number) => rows[0][column].trim() || t('colonne {number}', { number: column + 1 });
  const root = useRef<HTMLDivElement>(null), live = useRef<Draft | null>(null), latest = useRef(write), back = useRef<{ row: number; column: number } | null>(null);
  const [draft, show] = useState<Draft | null>(null);
  latest.current = write;
  const hold = (next: Draft | null) => { live.current = next; show(next); };
  // Valeurs envoyées que le tableau ne montre pas encore : un second geste rapide part de la première.
  const [sent, setSent] = useState<{ base: string | undefined; cells: ReadonlyMap<string, string> }>({ base: text, cells: new Map() });
  useEffect(() => { if (!sent.cells.size) return; const timer = window.setTimeout(() => setSent({ base: undefined, cells: new Map() }), 4000); return () => window.clearTimeout(timer); }, [sent]);
  const ownValue = (row: number, column: number) => sent.base === text ? sent.cells.get(`${row}:${column}`) : undefined;
  const put = (row: number, column: number, value: string, from: Parameters<WriteCell>[3]) => {
    setSent(current => from.base === text ? { base: text, cells: new Map([...current.base === text ? current.cells : [], [`${row}:${column}`, value]]) } : current);
    write(row, column, value, from);
  };
  const finish = (held: Draft | null, send: WriteCell) => {
    // Ouverte puis quittée sans rien taper, une cellule ne se récrit pas.
    const value = held && held.value !== held.before ? held.kind === 'url' && completeWebAddress(held.value) || held.value : held?.before;
    if (held && value !== held.before) send(held.row, held.column, value!, { base: held.base, before: held.own, typed: held.value });
  };
  const save = () => { const held = live.current; hold(null); finish(held, put); };
  // La vue peut être supprimée par quelqu’un d’autre pendant la saisie : le texte part quand même.
  useEffect(() => () => { const held = live.current; live.current = null; finish(held, latest.current); }, []);
  const place = draft && (draft.base === text ? draft : followCell(parseTableText(draft.base), rows, draft));
  const inPlace = Boolean(place && columns.includes(place.column) && groups.some(({ rows: lines }) => lines.includes(place.row)));
  // Validée au clavier, la cellule reprend le clavier.
  useEffect(() => {
    const cell = back.current;
    if (!cell || draft) return;
    back.current = null;
    (root.current?.querySelector<HTMLElement>(`[data-row="${cell.row}"] [data-column="${cell.column}"] .table-rows__cell`) ?? root.current)?.focus({ preventScroll: true });
  });
  const field = draft && <CellField kind={draft.kind} value={draft.value} before={draft.before} people={people} label={t('{label}, ligne {row}', { label: draft.label, row: place?.row ?? draft.row })}
    change={value => hold({ ...live.current!, value })} save={save} leave={keep => { back.current = place ?? draft; if (keep) save(); else hold(null); }}/>;
  return <div className="table-rows" ref={root} data-testid="table-rows" tabIndex={tab} role="region" aria-label={name}
    onPointerDown={event => event.stopPropagation()} onKeyDown={event => { if (!((event.ctrlKey || event.metaKey) && /^[zy]$/iu.test(event.key) && !(event.target instanceof HTMLInputElement && event.target.type !== 'checkbox' || event.target instanceof HTMLTextAreaElement))) event.stopPropagation(); }} onDoubleClick={event => event.stopPropagation()}
    onWheel={event => { const { scrollHeight, clientHeight, scrollWidth, clientWidth } = event.currentTarget; if (!event.ctrlKey && !event.metaKey && (scrollHeight > clientHeight || scrollWidth > clientWidth)) event.stopPropagation(); }}>
    {field && !inPlace && <div className="table-rows__away"><small>{t('Cette ligne ne paraît plus dans la vue. Votre saisie continue ici.')}</small>{field}</div>}
    <table aria-label={name}>
      <thead><tr><th scope="col" aria-label={t('Ligne')}/>{columns.map(column => <th scope="col" key={column}>{label(column)}</th>)}</tr></thead>
      {groups.map(({ value, label: title, rows: lines, rest }) => <tbody key={rest ? 'reste' : value ? `v:${value}` : 'vide'} aria-label={title || undefined} data-group={title || undefined}>
        {group !== undefined && <tr className="table-rows__group"><th scope="rowgroup" colSpan={columns.length + 1}><span>{title}</span> <small>{lines.length}</small>
          {editable && !rest && <button type="button" tabIndex={tab} aria-label={t('Ajouter une ligne dans « {label} »', { label: title })} onClick={() => add(group, value)}><Plus aria-hidden="true"/></button>}</th></tr>}
        {lines.map(row => <tr key={row} data-row={row}><th scope="row">{row}</th>{columns.map((column, index) => <td key={column} data-column={column} data-kind={kinds[column]?.kind}>
          {field && inPlace && place!.row === row && place!.column === column && value === groups.find(({ rows: some }) => some.includes(row))!.value ? field : <GridCell {...{ editable, tab }} words={words?.get(`${row}:${column}`)} setting={kinds[column]} options={options[index]} text={ownValue(row, column) ?? rows[row][column]} label={t('{label}, ligne {row}', { label: label(column), row })} open={() => { const own = ownValue(row, column), now = own ?? rows[row][column]; hold({ row, column, kind: kinds[column]?.kind ?? 'text', label: label(column), base: text, before: now, own, value: now }); }}
            write={next => put(row, column, next, { base: text, before: ownValue(row, column) })}/>}
        </td>)}</tr>)}
      </tbody>)}
    </table>
    {!groups.some(({ rows: lines }) => lines.length) && <p>{t('Aucune ligne ne correspond à cette vue.')}</p>}
    {editable && group === undefined && <button type="button" className="table-lanes__add" tabIndex={tab} onClick={() => add(undefined, '')}><Plus aria-hidden="true"/>{t('Ajouter une ligne')}</button>}
  </div>;
}

const Chip = ({ name, options }: { name: string; options: readonly ColumnOption[] }) =>
  <span className="table-chip" style={{ background: options.find(option => option.name === name)?.color || undefined }}>{name}</span>;

function GridCell({ words, setting, options, text, label, editable, tab, open, write }: {
  words?: BoardLabelTextFormat; setting: DynamicColumn | undefined; options: readonly ColumnOption[]; text: string; label: string; editable: boolean; tab: number; open: () => void; write: (value: string) => void;
}) {
  const [opened, setOpened] = useState(false), kind = setting?.kind ?? 'text';
  const shown = kind === 'choice' && text ? <Chip name={choiceOf(text)} options={options}/> : kind === 'multi' && text ? multiValues(text).map(name => <Chip key={name} {...{ name, options }}/>)
    : kind === 'date' && shownDate(text) !== text ? shownDate(text)
    : words && words.label.basis === normalizeBoardRichTextLines(text) ? <WordedText text={text} words={words} tab={tab}/>
    : splitWebAddresses(text).map(({ text: part, href }, index) => href ? <a key={index} href={href} target="_blank" rel="noopener noreferrer" tabIndex={tab}>{part}</a> : part);
  if (!editable) return <>{shown}</>;
  if (kind === 'check' && isCheckValue(text)) return <input type="checkbox" tabIndex={tab} aria-label={label} checked={text === checkedCell} onChange={() => write(text === checkedCell ? '' : checkedCell)}/>;
  if (kind === 'choice') return <select tabIndex={tab} aria-label={label} value={choiceOf(text)} style={{ background: options.find(({ name }) => name === choiceOf(text))?.color || undefined }} onChange={event => write(event.currentTarget.value)}>
    <option value=""/>{options.map(({ name }) => <option key={name}>{name}</option>)}</select>;
  if (kind === 'multi') return <details onToggle={event => setOpened(event.currentTarget.open)}><summary tabIndex={tab} aria-label={`${label} : ${text || t('vide')}`}>{shown || null}</summary>{opened && <OptionBoxes {...{ text, options, write, label }}/>}</details>;
  return <div className="table-rows__cell" role="button" tabIndex={tab} aria-label={`${label} : ${(kind === 'date' ? shownDate(text) : text) || t('vide')}`} data-wrong={kind === 'number' && text.trim() && numberOf(text) === undefined || undefined}
    onClick={event => { if (!(event.target instanceof HTMLAnchorElement)) open(); }} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === 'F2')) { event.preventDefault(); open(); } }}>{shown}</div>;
}

/** Un mot cache son adresse : elle se montre en entier, et le lien ne s’ouvre qu’au geste suivant. */
function WordLink({ href, tab, style, children }: { href: string; tab: number; style: CSSProperties; children: string }) {
  const [asked, setAsked] = useState<HTMLElement>(), canevif = secretLink(href);
  const ask = (event: MouseEvent<HTMLElement>) => { if (event.button < 2) { event.preventDefault(); setAsked(event.currentTarget); } };
  return <><a href={href} target="_blank" rel="noopener noreferrer" tabIndex={tab} style={style} onClick={ask} onAuxClick={ask}>{children}</a>
    {asked && <span onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <LinkWarningDialog warning={{ href, site: canevif ? siteOf(href) : href, canevif }} restoreFocus={asked} close={() => setAsked(undefined)}/></span>}</>;
}

/** Texte d’une cellule, avec ses mots en gras, en couleur ou en lien. */
function WordedText({ text, words, tab }: { text: string; words: BoardLabelTextFormat; tab: number }) {
  const source = normalizeBoardRichTextLines(text), parts = [];
  let at = 0;
  for (const { start, end, link, bold, italic, underline, strikethrough, color, family } of [...words.label.runs ?? []].sort((one, other) => one.start - other.start)) {
    if (start > at) parts.push(source.slice(at, start));
    const style = { fontWeight: bold ? 700 : undefined, fontStyle: italic ? 'italic' : undefined, color, fontFamily: family && boardRichTextFontFamily(family),
      textDecorationLine: [(underline || link) && 'underline', strikethrough && 'line-through'].filter(Boolean).join(' ') || undefined };
    parts.push(link ? <WordLink key={start} href={link} tab={tab} style={style}>{source.slice(start, end)}</WordLink> : <span key={start} style={style}>{source.slice(start, end)}</span>);
    at = end;
  }
  return <>{parts}{source.slice(at)}</>;
}

const day = /^\d{4}-\d{2}-\d{2}$/u;

function CellField({ kind, value, before, people, label, change, save, leave }: { kind: ColumnKind; value: string; before: string; people: readonly string[]; label: string; change: (value: string) => void; save: () => void; leave: (keep: boolean) => void }) {
  const list = useId(), done = useRef(false);
  const field = { autoFocus: true, 'aria-label': label, onBlur: () => { if (!done.current) save(); },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const input = event.currentTarget, listed = event.key === 'Enter' && !event.nativeEvent.isComposing && input instanceof HTMLTextAreaElement ? nextBullet(input) : undefined;
      if (listed) { event.preventDefault(); input.setRangeText(listed.text, listed.start, listed.end, 'end'); change(input.value); return; }
      if (event.nativeEvent.isComposing || event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey || kind === 'paragraph')) return;
      event.preventDefault();
      done.current = true;
      leave(event.key === 'Enter');
    } };
  // Une date à moitié tapée, ou un texte que ce champ ne montre pas, laisse la cellule comme elle était.
  if (kind === 'date') return <input type="date" max="9999-12-31" defaultValue={day.test(value) ? value : ''} {...field} onChange={({ currentTarget: { value: typed, validity } }) =>
    change(typed ? wholeDay(typed) ?? before : day.test(before) && !validity.badInput ? '' : before)}/>;
  if (kind === 'text' || kind === 'paragraph') return <textarea rows={kind === 'paragraph' ? 4 : 2} value={value} {...field} onChange={({ currentTarget }) => {
    const typed = bulletTyped(currentTarget);
    if (typed) { currentTarget.value = typed.value; currentTarget.setSelectionRange(typed.caret, typed.caret); }
    change(currentTarget.value);
  }}/>;
  return <><input inputMode={kind === 'number' ? 'decimal' : kind === 'url' ? 'url' : undefined} list={kind === 'person' ? list : undefined} value={value} {...field} onChange={event => change(event.currentTarget.value)}/>
    {kind === 'person' && <datalist id={list}>{people.map(person => <option key={person} value={person}/>)}</datalist>}</>;
}

/** Cases d’un choix multiple ; ce qui est coché s’écrit dans l’ordre des choix. */
export function OptionBoxes({ text, options, write, label }: { text: string; options: readonly ColumnOption[]; write: (value: string) => void; label: string }) {
  const chosen = new Set(multiValues(text)), offered = options.slice(0, groupLimit), more = options.length - offered.length;
  return <div className="table-boxes" role="group" aria-label={label}>{offered.map(({ name, color }) => <label key={name}><input type="checkbox" checked={chosen.has(name)} onChange={() => {
    const next = new Set(chosen);
    if (!next.delete(name)) next.add(name);
    write(options.filter(option => next.has(option.name)).map(option => option.name).join(', '));
  }}/><Chip name={name} options={[{ name, color }]}/></label>)}{more > 0 && <small>{t('{count} autres choix : écrivez-les dans « Tableau ».', { count: more })}</small>}</div>;
}
