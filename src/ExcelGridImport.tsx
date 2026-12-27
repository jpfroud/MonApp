import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { ExcelWorkbook, ExcelWorksheet, excelWorksheetToTable } from './excel-workbook';
import type { BoardObject, Point } from './model';
import { officePackageLimits } from './pptx-package';
import './excel-grid-import.css';
import { plural, t } from './i18n/text.ts';

type Loaded = { workbook: ExcelWorkbook; toTable: typeof excelWorksheetToTable };
type Props = { center: () => Point; close: () => void; insert: (object: BoardObject) => boolean };
const format = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const message = (error: unknown) => error instanceof Error ? error.message : t('Le classeur Excel n’a pas pu être lu.');

export default function ExcelGridImport({ center, close, insert }: Props) {
  const reading = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>();
  const [selected, setSelected] = useState('');
  const [sheet, setSheet] = useState<ExcelWorksheet>();
  const [error, setError] = useState('');
  useEffect(() => () => reading.current?.abort(), []);

  function selectSheet(workbook: ExcelWorkbook, id: string) {
    setSelected(id);
    setError('');
    setSheet(undefined);
    try { setSheet(workbook.readSheet(id)); }
    catch (failure) { setError(message(failure)); }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    reading.current?.abort();
    setBusy(false);
    setLoaded(undefined);
    setSelected('');
    setSheet(undefined);
    setError('');
    if (!/\.xlsx$/iu.test(file.name) || !file.size || file.size > officePackageLimits.archiveBytes) {
      setError(t('Sélectionnez un classeur .xlsx de 32 Mio maximum.'));
      return;
    }
    const controller = new AbortController();
    reading.current = controller;
    setBusy(true);
    try {
      const [parser, data] = await Promise.all([import('./excel-workbook'), file.arrayBuffer()]);
      controller.signal.throwIfAborted();
      const workbook = await parser.openExcelWorkbook(new Uint8Array(data), controller.signal);
      controller.signal.throwIfAborted();
      setLoaded({ workbook, toTable: parser.excelWorksheetToTable });
      selectSheet(workbook, workbook.sheets[0].id);
    } catch (failure) {
      if (!controller.signal.aborted) setError(message(failure));
    } finally {
      if (reading.current === controller) {
        reading.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !loaded || !sheet) return;
    if (insert(loaded.toTable(sheet, center()))) close();
    else setError(t('La feuille n’a pas été ajoutée. Vérifiez que vous pouvez modifier le tableau.'));
  }

  const sample = sheet?.rows.slice(0, 5);
  return <form className="stack-form" onSubmit={submit}>
    <label>{t('Classeur Excel')}<input type="file" autoFocus accept={'.xlsx,' + format} onChange={event => void readFile(event)}/></label>
    {busy && <p className="field-hint" role="status">{t('Lecture du classeur…')}</p>}
    {loaded && <label>{t('Feuille de calcul')}<select value={selected} onChange={event => selectSheet(loaded.workbook, event.currentTarget.value)}>
      {loaded.workbook.sheets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {loaded && loaded.workbook.hiddenSheets > 0 && <p className="field-hint">{plural(loaded.workbook.hiddenSheets, 'Une feuille masquée dans Excel n’est pas proposée.', '{count} feuilles masquées dans Excel ne sont pas proposées.', { count: loaded.workbook.hiddenSheets })}</p>}
    {sheet && sample && <>
      <p className="field-hint" role="status">{plural(sheet.rows.length, '1 ligne', '{count} lignes', { count: sheet.rows.length })}, {plural(sheet.rows[0].length, '1 colonne', '{count} colonnes', { count: sheet.rows[0].length })}.
        {sheet.uncachedFormulas > 0 && <> {plural(sheet.uncachedFormulas, 'Une formule sans valeur enregistrée restera vide.', '{uncachedFormulas} formules sans valeur enregistrée resteront vides.', { uncachedFormulas: sheet.uncachedFormulas })}</>}
        {sheet.hiddenRows > 0 && <> {plural(sheet.hiddenRows, 'Une ligne masquée dans Excel n’est pas importée.', '{count} lignes masquées dans Excel ne sont pas importées.', { count: sheet.hiddenRows })}</>}
        {sheet.hiddenColumns > 0 && <> {plural(sheet.hiddenColumns, 'Une colonne masquée dans Excel n’est pas importée.', '{count} colonnes masquées dans Excel ne sont pas importées.', { count: sheet.hiddenColumns })}</>}</p>
      <div className="excel-import-preview" role="region" aria-label={t('Aperçu de la feuille')} tabIndex={0}>
        <table aria-label={t('Premières lignes de la feuille Excel')}>
          <thead><tr>{sample[0].map((cell, index) => <th scope="col" key={index}>{cell}</th>)}</tr></thead>
          <tbody>{sample.slice(1).map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={busy || !sheet}>{t('Importer la feuille')}</button>
    </div>
  </form>;
}
