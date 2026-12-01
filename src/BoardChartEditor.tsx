import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  boardChartCsv, boardChartLimits, decodeBoardChart, encodeBoardChart, parseChartNumber,
  type BoardChart, type BoardChartKind,
} from '../server/board-chart.mjs';
import { downloadFile } from './board-files';
import { parseTableText } from './table';
import './board-chart-editor.css';

interface Completion { accept: () => void; reject: (message?: string) => void }
interface Props {
  text: string;
  readOnly: boolean;
  canReplicateContent?: boolean;
  save: (next: string, expectedText: string, completion: Completion) => boolean;
  close: () => void;
  renderPreview?: (encoded: string) => ReactNode;
}

interface DraftRow { id: string; label: string; value: string }
type ChartDraft = Omit<BoardChart, 'rows'> & { rows: DraftRow[] };
interface RowErrors { label: string; value: string }
interface PreparedChart { chart: BoardChart | null; encoded: string | null; issues: RowErrors[]; error: string }

const kindLabels: Record<BoardChartKind, string> = { bar: 'Barres', line: 'Courbe', pie: 'Secteurs' };
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
const columnLabel = (index: number) => String.fromCharCode(65 + index);
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

function draftFrom(chart: BoardChart): ChartDraft {
  return { ...chart, rows: chart.rows.map(({ label, value }, index) => ({ id: `row-${index}`, label, value: String(value) })) };
}

function prepareChart(draft: ChartDraft): PreparedChart {
  const { kind, title, series, unit } = draft;
  const rows: BoardChart['rows'] = [];
  const issues = draft.rows.map(row => {
    const number = parseChartNumber(row.value);
    const label = !/[^\s\p{Cf}]/u.test(row.label) ? 'Indiquez une catégorie.'
      : unsafeText.test(row.label) ? 'La catégorie contient un caractère invalide.'
        : row.label.replace(/\r\n?/gu, '\n').length > boardChartLimits.label ? `La catégorie accepte ${boardChartLimits.label} caractères.` : '';
    const value = number === null ? 'Indiquez un nombre de −1 000 000 000 à 1 000 000 000, avec six décimales au plus.'
      : kind === 'pie' && number < 0 ? 'Un secteur doit avoir une valeur positive ou nulle.' : '';
    if (!label && !value && number !== null) rows.push({ label: row.label, value: number });
    return { label, value };
  });
  if (rows.length !== draft.rows.length) return { chart: null, encoded: null, issues, error: '' };
  try {
    const chart = { kind, title, series, unit, rows };
    return { chart, encoded: encodeBoardChart(chart), issues, error: '' };
  } catch (error) {
    return { chart: null, encoded: null, issues, error: error instanceof Error ? error.message : 'Le graphique n’a pas pu être préparé.' };
  }
}

interface DataTableProps {
  draft: ChartDraft;
  issues: RowErrors[];
  readOnly: boolean;
  update: (id: string, patch: Partial<Pick<DraftRow, 'label' | 'value'>>) => void;
  move: (index: number, offset: number) => void;
  remove: (index: number) => void;
}

function ChartDataTable({ draft, issues, readOnly, update, move, remove }: DataTableProps) {
  const fieldId = useId();
  return <div className="chart-table-scroll" role="region" aria-label="Tableau des données défilant" tabIndex={0}>
    <table className={`chart-data-table${readOnly ? ' is-reading' : ''}`} aria-label="Données du graphique">
      <thead><tr><th scope="col">Ligne</th><th scope="col">Catégorie</th><th scope="col">Valeur</th>{!readOnly && <th scope="col">Actions</th>}</tr></thead>
      <tbody>{draft.rows.map((row, index) => {
        const n = index + 1;
        const labelHint = `${fieldId}-${row.id}-label`;
        const valueHint = `${fieldId}-${row.id}-value`;
        const rowErrors = issues[index];
        return <tr key={row.id}>
          <th scope="row">{n}</th>
          <td>{readOnly ? row.label : <>
            <textarea rows={1} aria-label={`Catégorie ${n}`} maxLength={boardChartLimits.label} value={row.label} data-chart-focus={`label-${row.id}`}
              aria-invalid={Boolean(rowErrors?.label)} aria-describedby={rowErrors?.label ? labelHint : undefined}
              onChange={event => update(row.id, { label: event.currentTarget.value })}/>
            {rowErrors?.label && <span className="chart-cell-error" id={labelHint}>{rowErrors.label}</span>}
          </>}</td>
          <td>{readOnly ? numberFormat.format(Number(row.value)) : <>
            <input aria-label={`Valeur ${n}`} inputMode="decimal" maxLength={32} autoComplete="off" value={row.value}
              aria-invalid={Boolean(rowErrors?.value)} aria-describedby={rowErrors?.value ? valueHint : undefined}
              onChange={event => update(row.id, { value: event.currentTarget.value })}/>
            {rowErrors?.value && <span className="chart-cell-error" id={valueHint}>{rowErrors.value}</span>}
          </>}</td>
          {!readOnly && <td><div className="chart-row-actions">
            <button type="button" className="button button-secondary" aria-label={`Monter la ligne ${n}`} aria-disabled={index === 0}
              data-chart-focus={`up-${row.id}`} onClick={() => move(index, -1)}>↑</button>
            <button type="button" className="button button-secondary" aria-label={`Descendre la ligne ${n}`} aria-disabled={n === draft.rows.length}
              data-chart-focus={`down-${row.id}`} onClick={() => move(index, 1)}>↓</button>
            <button type="button" className="text-button" aria-label={`Supprimer la ligne ${n}`} onClick={() => remove(index)}>Supprimer</button>
          </div></td>}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export default function BoardChartEditor({ text, readOnly, canReplicateContent = true, save, close, renderPreview }: Props) {
  const committed = useMemo(() => {
    const value = decodeBoardChart(text);
    return value ? draftFrom(value) : null;
  }, [text]);
  const [draft, setDraft] = useState<{ chart: ChartDraft; base: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const display = readOnly ? committed : draft?.chart ?? committed;
  const prepared = useMemo(() => display ? prepareChart(display) : null, [display]);
  const encoded = prepared?.encoded ?? null;
  const stale = !readOnly && !!draft && draft.base !== text && encoded !== text;
  const form = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLTextAreaElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  const nextFocus = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    const button = exportButton.current;
    (first.current ?? (button?.disabled ? form.current : button))?.focus({ preventScroll: true });
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    form.current?.querySelector<HTMLElement>(`[data-chart-focus="${target}"]`)?.focus();
  }, [draft]);

  function edit(next: ChartDraft) {
    setDraft(previous => ({ chart: next, base: previous && encoded !== text ? previous.base : text }));
    setFailure('');
  }

  function addRow() {
    if (!display || display.rows.length >= boardChartLimits.rows) return;
    const id = crypto.randomUUID();
    nextFocus.current = `label-${id}`;
    edit({ ...display, rows: [...display.rows, { id, label: '', value: '' }] });
  }

  function moveRow(index: number, offset: number) {
    if (!display) return;
    const destination = index + offset;
    if (destination < 0 || destination >= display.rows.length) return;
    const rows = [...display.rows];
    const row = rows[index];
    [rows[index], rows[destination]] = [rows[destination], row];
    nextFocus.current = `${offset < 0 ? 'up' : 'down'}-${row.id}`;
    edit({ ...display, rows });
  }

  function removeRow(index: number) {
    if (!display) return;
    const rows = display.rows.filter((_, position) => index !== position);
    const adjacent = rows[Math.min(index, rows.length - 1)];
    nextFocus.current = adjacent ? `label-${adjacent.id}` : 'add';
    edit({ ...display, rows });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || pending || stale || !draft || encoded === null || encoded === text) return;
    setFailure('');
    setPending(true);
    if (!save(encoded, draft.base, {
      accept: () => { if (mounted.current) close(); },
      reject: message => {
        if (!mounted.current) return;
        setPending(false);
        setFailure(message ?? 'Le graphique n’a pas pu être enregistré.');
      },
    })) {
      setPending(false);
      setFailure('Attendez la synchronisation du tableau, puis réessayez.');
    }
  }

  function exportCsv() {
    const chart = prepared?.chart;
    if (!canReplicateContent || !chart) return;
    setFailure('');
    try { downloadFile(new Blob([boardChartCsv(chart)], { type: 'text/csv;charset=utf-8' }), `${chart.title.trim() || 'Graphique'}.csv`); }
    catch (error) { setFailure(error instanceof Error ? error.message : 'L’export du graphique a échoué.'); }
  }

  if (!display || !prepared) return <p className="form-error" role="alert">Ce graphique ne peut pas être lu.</p>;

  return <form ref={form} tabIndex={-1} className="board-chart-editor" onSubmit={submit} onKeyDown={event => {
    if (!readOnly && !event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    {readOnly ? <header className="chart-reading-heading">
      <h3>{display.title.trim() ? display.title : 'Graphique sans titre'}</h3>
      <p>{[kindLabels[display.kind], display.series, display.unit].filter(Boolean).join(' · ')}</p>
    </header> : <fieldset className="chart-metadata" disabled={pending}>
      <label>Titre du graphique<textarea rows={1} ref={first} data-chart-focus="title" maxLength={boardChartLimits.title}
        value={display.title} onChange={event => edit({ ...display, title: event.currentTarget.value })}/></label>
      <label>Type de graphique<select value={display.kind} onChange={event => edit({ ...display, kind: event.currentTarget.value as BoardChartKind })}>
        {Object.entries(kindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label>Nom de la série<textarea rows={1} maxLength={boardChartLimits.series} value={display.series} onChange={event => edit({ ...display, series: event.currentTarget.value })}/></label>
      <label>Unité<textarea rows={1} maxLength={boardChartLimits.unit} value={display.unit} onChange={event => edit({ ...display, unit: event.currentTarget.value })}/></label>
    </fieldset>}
    {renderPreview && encoded !== null && <section className="chart-editor-preview" aria-label="Aperçu du graphique">{renderPreview(encoded)}</section>}
    <fieldset className="chart-data-fields" disabled={pending}>
      {!readOnly && <p className="chart-editor-hint">Utilisez une virgule ou un point pour les décimales.</p>}
      <ChartDataTable draft={display} issues={prepared.issues} readOnly={readOnly}
        update={(id, patch) => edit({ ...display, rows: display.rows.map(row => row.id === id ? { ...row, ...patch } : row) })}
        move={moveRow} remove={removeRow}/>
      {!readOnly && <button className="button button-secondary chart-add-row" type="button" data-chart-focus="add"
        disabled={display.rows.length >= boardChartLimits.rows} onClick={addRow}>Ajouter une ligne</button>}
      {display.rows.length === 0 && <p className="chart-editor-hint">Aucune ligne de données.</p>}
      {!readOnly && display.rows.length >= boardChartLimits.rows && <p className="chart-editor-hint">Le graphique contient le maximum de {boardChartLimits.rows} lignes.</p>}
    </fieldset>
    {stale && !pending && <div className="chart-editor-conflict" role="status">
      <p>Le graphique a changé sur le tableau. Vos données sont encore dans l’éditeur.</p>
      <div className="chart-conflict-actions">
        <button type="button" className="button button-secondary" onClick={() => { nextFocus.current = 'title'; setDraft(null); setFailure(''); }}>Charger le graphique actuel</button>
        <button type="button" className="button button-secondary" onClick={() => { nextFocus.current = 'title'; setDraft({ chart: display, base: text }); setFailure(''); }}>Conserver mes données</button>
      </div>
    </div>}
    {prepared.error && <p className="form-error" role="alert">{prepared.error}</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <div className="dialog-actions">
      {pending && <span className="chart-editor-progress" role="status">Enregistrement…</span>}
      <button ref={exportButton} type="button" className="button button-secondary" disabled={!canReplicateContent || encoded === null} onClick={exportCsv}>Exporter en CSV</button>
      {!readOnly && <button type="submit" className="button button-primary" disabled={pending || stale || encoded === null || encoded === text}>Enregistrer le graphique</button>}
    </div>
  </form>;
}

export function ChartFromGrid({ text, onCreate }: { text?: string; onCreate: (encoded: string) => boolean }) {
  const grid = useMemo(() => parseTableText(text), [text]);
  const columns = grid[0].length;
  const [heading, setHeading] = useState(true);
  const [category, setCategory] = useState(0);
  const [value, setValue] = useState(1);
  const [errors, setErrors] = useState<string[]>([]);
  const categoryIndex = Math.min(category, columns - 1);
  const valueIndex = value < columns && value !== categoryIndex ? value : categoryIndex === 0 ? 1 : 0;
  const offset = heading ? 1 : 0;

  useEffect(() => { setErrors([]); }, [text]);

  function changeColumn(field: 'category' | 'value', next: number) {
    if (field === 'category') {
      setCategory(next);
      if (next === valueIndex) setValue(categoryIndex);
    } else {
      setValue(next);
      if (next === categoryIndex) setCategory(valueIndex);
    }
    setErrors([]);
  }

  function create() {
    if (columns < 2) return;
    if (grid.length <= offset) { setErrors(['Ajoutez une ligne de données après les en-têtes.']); return; }
    if (grid.length - offset > boardChartLimits.rows) {
      setErrors([`Le graphique accepte ${boardChartLimits.rows} lignes au maximum. Retirez une ligne de la grille ou activez les en-têtes.`]);
      return;
    }
    const chart = prepareChart({
      kind: 'bar', title: '', series: heading ? grid[0][valueIndex] : '', unit: '',
      rows: grid.slice(offset).map((row, index) => ({ id: `grid-${index}`, label: row[categoryIndex], value: row[valueIndex] })),
    });
    if (chart.encoded === null) {
      const issues = chart.issues.flatMap(({ label, value: number }, index) => {
        const row = offset + index + 1;
        return [label && `Ligne ${row}, colonne ${columnLabel(categoryIndex)}. ${label}`,
          number && `Ligne ${row}, colonne ${columnLabel(valueIndex)}. ${number}`].filter(Boolean);
      });
      setErrors(chart.error ? [chart.error] : issues);
      return;
    }
    setErrors(onCreate(chart.encoded) ? [] : ['Le graphique n’a pas pu être créé. Attendez la synchronisation du tableau, puis réessayez.']);
  }

  const choices = grid[0].map((name, index) => <option key={index} value={index}>
    {columnLabel(index)}{heading && name.trim() ? ` · ${name.trim().slice(0, 64)}` : ''}
  </option>);

  return <div className="chart-from-grid">
    {columns < 2 ? <p className="chart-editor-hint">Ajoutez une deuxième colonne pour choisir les catégories et les valeurs.</p> : <>
      <label className="chart-grid-check"><input type="checkbox" checked={heading} onChange={event => { setHeading(event.currentTarget.checked); setErrors([]); }}/>
        La première ligne contient les en-têtes</label>
      <div className="chart-grid-columns">
        <label>Colonne des catégories<select value={categoryIndex} onChange={event => changeColumn('category', Number(event.currentTarget.value))}>{choices}</select></label>
        <label>Colonne des valeurs<select value={valueIndex} onChange={event => changeColumn('value', Number(event.currentTarget.value))}>{choices}</select></label>
      </div>
      {errors.length > 0 && <ul className="chart-grid-errors" role="alert">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      <button type="button" className="button button-secondary" onClick={create}>Créer le graphique</button>
    </>}
  </div>;
}
