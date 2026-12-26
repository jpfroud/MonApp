import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../home/workspace-api';
import { FolderInput, WorkProgress } from './FolderInput';
import { readMuralFolder, type MuralEntry, type MuralFolder } from './mural-folder';
import { prepareBoard } from './prepare-board';
import { reportOf, saveReports } from './reports';
import './mural-import.css';
import { locale, plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Result = { entry: MuralEntry; state: 'created' | 'present' | 'refused'; boardId?: string; summary: string; report?: string };
type Board = { id: string };

/** « Importer depuis Mural », pour une personne : ses tableaux arrivent dans ses tableaux personnels, visibles d’elle seule. */
export default function PersonalMuralImport({ accountId, close, setImporting, openBoard, importPdf, imported }: {
  accountId: string; close: () => void; setImporting: (busy: boolean) => void; openBoard: (id: string) => void; importPdf: () => void; imported: () => void;
}) {
  const [folder, setFolder] = useState<MuralFolder | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [work, setWork] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState('');
  const running = useRef<AbortController | null>(null);
  const summaryTitle = useRef<HTMLHeadingElement>(null);
  const headers = { 'X-Canevif-Account': accountId };
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => { if (results.length && !work) summaryTitle.current?.focus(); }, [results, work]);

  async function choose(files: File[]) {
    setError('');
    setResults([]);
    try {
      const read = await readMuralFolder(files);
      if (!read.entries.length) throw new Error(t('Ce dossier ne contient aucun tableau à reprendre.'));
      setFolder(read);
      setChosen(new Set(read.entries.length === 1 ? [read.entries[0].id] : []));
    } catch (failure) { setFolder(null); setError(failure instanceof Error ? failure.message : t('Ce dossier est illisible.')); }
  }

  async function importEntries(entries: readonly MuralEntry[], again = false) {
    if (!folder || running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setImporting(true);
    setError('');
    const done = new Map(results.map(result => [result.entry.id, result]));
    try {
      const { boards } = await request<{ boards: Board[] }>('/api/boards', signal, 'GET', undefined, headers);
      const before = new Set(boards.map(({ id }) => id));
      for (const [index, entry] of entries.entries()) {
        signal.throwIfAborted();
        setWork({ done: index, total: entries.length });
        let report: string | undefined;
        try {
          const prepared = await prepareBoard(folder, entry, signal);
          report = reportOf(prepared);
          if (prepared.problem) throw new Error(prepared.problem);
          const { counts } = prepared.report;
          // Le même tableau garde le même identifiant d’import : recommencer ne crée pas de double, sauf demande expresse.
          const { board } = await request<{ board: Board }>('/api/boards/import', signal, 'POST', {
            format: 'canevif-board', version: 2, name: prepared.name, scene: prepared.scene,
            importId: `mural-${entry.directory}${again ? `-${crypto.randomUUID()}` : ''}`,
          }, { ...headers, 'X-Canevif-Native-Archive-Shape-Labels': '1' }, 60_000);
          done.set(entry.id, { entry, boardId: board.id, report, state: 'created',
            summary: before.has(board.id) ? t('Déjà importé, sans changement.') : t('Repris à l’identique : {imported}. Simplifiés : {simplified}. Perdus : {lost}.', { imported: counts.imported, simplified: counts.simplified, lost: counts.lost }) });
        } catch (failure) {
          signal.throwIfAborted();
          const present = failure instanceof ApiError && (failure.status === 404 || failure.code === 'board_import_request_changed');
          done.set(entry.id, { entry, report, state: present ? 'present' : 'refused', summary: present
            ? failure.status === 404 ? t('Déjà importé, puis archivé ou transmis.') : t('Déjà importé, et différent de ce dossier.')
            : failure instanceof ApiError || failure instanceof Error && failure.name === 'Error' ? failure.message : t('La réponse du serveur est indisponible.') });
        }
        setResults([...done.values()]);
      }
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof ApiError ? failure.message : t('La réponse du serveur est indisponible.'));
      else setError(t('Import arrêté. Les tableaux déjà importés sont gardés.'));
    } finally {
      running.current = null;
      setWork(null);
      setImporting(false);
      if (done.size) imported();
    }
  }

  const finished = new Map(results.map(result => [result.entry.id, result]));
  const waiting = folder?.entries.filter(({ id }) => finished.get(id)?.state !== 'created' && finished.get(id)?.state !== 'present') ?? [];
  const selected = waiting.filter(({ id }) => chosen.has(id));
  const toggle = (id: string, on: boolean) => setChosen(current => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
  return <div className="mural-import mural-personal">
    <p className="dialog-subtitle">{t('Vos tableaux arrivent dans vos tableaux personnels. Vous seul les voyez jusqu’à ce que vous les partagiez.')}</p>
    <FolderInput disabled={work !== null} choose={files => void choose(files)} autoFocus/>
    {!folder && <p className="field-hint">{rich('Pas de dossier ? Demandez-le à la personne qui administre votre espace. Vous pouvez aussi exporter un tableau de Mural en PDF, puis <link>l’importer ici</link> : il devient une image par page, non modifiable.', { link: text => <button type="button" className="text-button" onClick={importPdf}>{text}</button> })}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {work && <WorkProgress label={t('Import')} {...work} stop={() => running.current?.abort()}/>}
    {results.length > 0 && <section aria-label={t('Compte rendu')}><h3 ref={summaryTitle} tabIndex={-1}>{t('Compte rendu')}</h3>
      <ul className="mural-results">{results.map(({ entry, state, boardId, summary }) => <li key={entry.id}><span><bdi>{entry.title}</bdi><small>{summary}</small></span>
        {boardId ? <button type="button" className="button button-secondary" disabled={work !== null} onClick={() => openBoard(boardId)} aria-label={t('Ouvrir {title}', { title: entry.title })}>{t('Ouvrir')}</button>
          : state === 'present' && <button type="button" className="button button-secondary" disabled={work !== null} onClick={() => void importEntries([entry], true)} aria-label={t('Importer une nouvelle copie de {title}', { title: entry.title })}>{t('Nouvelle copie')}</button>}</li>)}</ul>
      <button type="button" className="text-button" onClick={() => saveReports(results.flatMap(({ report }) => report ? [report] : []))}>{t('Télécharger le compte rendu détaillé')}</button></section>}
    {folder && waiting.length > 0 && <fieldset disabled={work !== null}><legend>{plural(waiting.length, '{count} tableau à reprendre', '{count} tableaux à reprendre', { count: waiting.length.toLocaleString(locale) })}</legend>
      {waiting.length > 1 && <label className="mural-check"><input type="checkbox" checked={selected.length === waiting.length} onChange={event => setChosen(new Set(event.currentTarget.checked ? waiting.map(({ id }) => id) : []))}/>{' '}{t('Tout choisir')}</label>}
      <ul className="mural-choices">{waiting.map(entry => <li key={entry.id}><label className="mural-check"><input type="checkbox" checked={chosen.has(entry.id)} onChange={event => toggle(entry.id, event.currentTarget.checked)}/>
        <span><bdi>{entry.title}</bdi><small>{entry.archived ? rich('{room}, archivé dans Mural', { room: <bdi>{entry.room.name}</bdi> }) : <bdi>{entry.room.name}</bdi>}</small></span></label></li>)}</ul></fieldset>}
    <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={work !== null} onClick={close}>{results.length ? t('Fermer') : t('Annuler')}</button>
      {folder && waiting.length > 0 && <button type="button" className="button button-primary" disabled={work !== null || !selected.length} onClick={() => void importEntries(selected)}>{selected.length ? plural(selected.length, 'Importer {count} tableau', 'Importer {count} tableaux', { count: selected.length.toLocaleString(locale) }) : t('Importer')}</button>}</div>
  </div>;
}
