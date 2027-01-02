import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { renderBoardSvg } from './board-svg';
import type { BoardObject } from './model';
import { orgChartCsvByteLimit, orgChartFromCsv, orgChartPreviewLabels } from './org-chart-csv';
import { plural, t } from './i18n/text.ts';
import { rich } from './i18n/rich';
import { plainText } from '../server/plain-text.mjs';
import { useUnsavedWriting } from './unsaved-writing';

export { boardDiagramLimit } from './mermaid-flowchart';

interface Props {
  close: () => void;
  setImporting: (value: boolean) => void;
  insert: (objects: BoardObject[]) => Promise<void>;
}

type Preview = ReturnType<typeof orgChartFromCsv> & { url: string };

export default function OrgChartImport({ close, setImporting, insert }: Props) {
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const writing = useUnsavedWriting(source);
  const alive = useRef(true);
  const url = useRef('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (url.current) URL.revokeObjectURL(url.current);
    };
  }, []);

  function clearPreview() {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = '';
    setPreview(undefined);
    setError('');
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || busy.current) return;
    clearPreview();
    setSource('');
    if (file.size > orgChartCsvByteLimit) {
      setError(t('Le CSV de l’organigramme dépasse 64 Kio.'));
      return;
    }
    busy.current = true;
    setPhase('reading');
    try {
      const contents = plainText(new Uint8Array(await file.arrayBuffer()), navigator.languages);
      if (contents === undefined) throw new Error('unreadable');
      if (alive.current) setSource(contents);
    } catch {
      if (alive.current) setError(t('Le fichier n’a pas pu être lu. Utilisez un CSV encodé en UTF-8.'));
    } finally {
      busy.current = false;
      if (alive.current) setPhase(null);
    }
  }

  function showPreview() {
    if (busy.current || preview) return;
    clearPreview();
    try {
      const chart = orgChartFromCsv(source);
      url.current = URL.createObjectURL(renderBoardSvg(chart.objects));
      setPreview({ ...chart, url: url.current });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('L’aperçu de l’organigramme a échoué.'));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !preview) return;
    busy.current = true;
    setImporting(true);
    setPhase('importing');
    setError('');
    writing.done();
    try {
      await insert(preview.objects);
    } catch (failure) {
      writing.again();
      if (alive.current) setError(failure instanceof Error ? failure.message : t('L’organigramme n’a pas pu être inséré.'));
    } finally {
      busy.current = false;
      setImporting(false);
      if (alive.current) setPhase(null);
    }
  }

  const names = orgChartPreviewLabels(preview?.people ?? []);
  return <form className="stack-form mermaid-import" onSubmit={submit}>
    <div className={preview ? 'mermaid-import-body mermaid-import-with-preview' : 'mermaid-import-body'}>
      <div className="stack-form">
        <label>{t('Contenu CSV')}<textarea rows={7} autoFocus value={source}
          spellCheck={false} aria-describedby="org-chart-format" disabled={phase !== null}
          onChange={event => { setSource(event.currentTarget.value); clearPreview(); }}/></label>
        <p id="org-chart-format" className="field-hint">
          {rich('Utilisez <code>PersonID,SupervisorID,Name,Title</code> ou <code>Identifiant;Responsable;Nom;Fonction</code> comme en-têtes. La fonction est facultative. Laissez le responsable vide pour chaque personne au sommet de l’organigramme. Le CSV accepte jusqu’à 100 personnes.', { code: text => <code>{text}</code> })}
        </p>
        <label>{t('Fichier CSV')}<input type="file" accept=".csv,text/csv,text/plain" disabled={phase !== null}
          onChange={event => void loadFile(event)}/></label>
      </div>
      {preview && <figure className="mermaid-import-preview">
        <div className="mermaid-preview-viewport"><img src={preview.url} alt={t('Aperçu de l’organigramme')}/></div>
        <figcaption><span role="status">{plural(preview.people.length, '1 personne', '{count} personnes', { count: preview.people.length })}</span></figcaption>
        <details className="org-chart-relations">
          <summary>{t('Lire les relations hiérarchiques')}</summary>
          <ul aria-label={t('Relations hiérarchiques')} tabIndex={0}>{preview.people.map(person => <li key={person.id}>
            {names.get(person.id)}{person.title ? ' · ' + person.title : ''}
            {person.managerId && <> · {t('Responsable {name}', { name: names.get(person.managerId) ?? '' })}</>}
          </li>)}</ul>
        </details>
      </figure>}
    </div>
    {phase && <p className="field-hint" role="status">{phase === 'reading' ? t('Lecture du fichier…') : t('Insertion de l’organigramme…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'importing'} onClick={() => { writing.done(); close(); }}>{t('Annuler')}</button>
      <button type="button" className="button button-secondary" disabled={phase !== null || !source} onClick={showPreview}>{t('Prévisualiser')}</button>
      <button type="submit" className="button button-primary" disabled={phase !== null || !preview}>{t('Insérer l’organigramme')}</button>
    </div>
  </form>;
}
