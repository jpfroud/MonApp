import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { parseStickyBatch, stickyBatchLimits, type StickyBatchIssue } from './sticky-batch';
import { parseStickyCellBatch, type StickyCellIssue, type StickyCellLayout } from './sticky-cell-batch';
import { useUnsavedWriting } from './unsaved-writing';
import './sticky-batch.css';
import { plural, t } from './i18n/text.ts';

export { stickyBatchPlacement, stickyCellBatchPlacement } from './sticky-batch';

export type StickyBatchSubmission = { mode: 'lines'; notes: readonly string[] } | { mode: 'cells'; layout: StickyCellLayout };

interface Props {
  canCreate: boolean;
  /** Raison à donner quand la création est retirée. */
  unavailable?: string;
  onSubmit: (submission: StickyBatchSubmission) => Promise<void>;
  onClose: () => void;
}

const previewCount = 4;
const previewLength = 120;

function explainIssue(issue: StickyBatchIssue) {
  if (issue.kind === 'input-too-long') return t('La saisie dépasse 65\u202f536 caractères. Répartissez les idées en plusieurs lots.');
  if (issue.kind === 'note-too-long') return t('La ligne {line} dépasse {noteLength} caractères. Raccourcissez cette idée.', { line: issue.line, noteLength: stickyBatchLimits.noteLength });
  return t('Le lot dépasse {notes} post-it. Répartissez les idées en plusieurs lots.', { notes: stickyBatchLimits.notes });
}

function explainCellIssue(issue: StickyCellIssue) {
  switch (issue.kind) {
    case 'input-too-long': return t('La saisie dépasse 65\u202f536 caractères. Collez une plage plus petite.');
    case 'malformed': return t('Le tableau collé est illisible. Copiez de nouveau les cellules depuis le tableur.');
    case 'grid-too-large': return t('La grille est trop grande. Collez une plage avec moins de lignes ou de colonnes.');
    case 'too-many-notes': return t('La plage contient plus de {notes} cellules renseignées. Choisissez une plage plus petite.', { notes: stickyBatchLimits.notes });
    case 'note-too-long': return t('La cellule ligne {row}, colonne {column} dépasse {count} caractères.', { row: issue.row + 1, column: issue.column + 1, count: stickyBatchLimits.noteLength });
  }
}

function previewText(note: string) {
  const letters = Array.from(note);
  return letters.length > previewLength ? `${letters.slice(0, previewLength).join('')}…` : note;
}

export default function StickyBatch({ canCreate, unavailable, onSubmit, onClose }: Props) {
  const field = useId();
  const [mode, setMode] = useState<StickyBatchSubmission['mode']>('lines');
  const [drafts, setDrafts] = useState({ lines: '', cells: '' });
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const inFlight = useRef<symbol | null>(null);
  const draft = drafts[mode];
  const writing = useUnsavedWriting([drafts.lines, drafts.cells].filter(text => text.trim()).join('\n\n'));
  const parsed = useMemo(() => mode === 'lines' ? { mode: 'lines' as const, ...parseStickyBatch(draft) }
    : { mode: 'cells' as const, ...parseStickyCellBatch(draft) }, [draft, mode]);
  const fieldError = parsed.mode === 'lines' ? parsed.issue && explainIssue(parsed.issue) : parsed.issue && explainCellIssue(parsed.issue);
  const count = parsed.mode === 'lines' ? parsed.notes.length : parsed.layout?.cells.length ?? 0;
  const canSubmit = canCreate && !parsed.issue && count > 0;

  useLayoutEffect(() => () => { inFlight.current = null; }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canSubmit) return;
    const submission: StickyBatchSubmission | null = parsed.mode === 'lines' ? { mode: 'lines', notes: parsed.notes }
      : parsed.layout && { mode: 'cells', layout: parsed.layout };
    if (!submission) return;
    const attempt = Symbol();
    inFlight.current = attempt;
    setPending(true);
    setSubmitError('');
    let accepted = false;
    try {
      await onSubmit(submission);
      accepted = true;
    } catch (cause) {
      if (inFlight.current === attempt) {
        setSubmitError(cause instanceof Error && cause.message ? cause.message : t('La création des post-it a échoué. Réessayez.'));
      }
    } finally {
      if (inFlight.current === attempt) {
        inFlight.current = null;
        setPending(false);
        if (accepted) { writing.done(); onClose(); }
      }
    }
  }

  return <form className="stack-form sticky-batch" onSubmit={submit}>
    <label>{t('Format des données')}
      <select value={mode} disabled={pending} onChange={event => {
        setMode(event.currentTarget.value === 'cells' ? 'cells' : 'lines');
        setSubmitError('');
      }}>
        <option value="lines">{t('Une idée par ligne')}</option>
        <option value="cells">{t('Cellules d’un tableur')}</option>
      </select>
    </label>
    <div className="sticky-batch-field">
      <label htmlFor={field}>{mode === 'lines' ? t('Une idée par ligne') : t('Cellules du tableur')}</label>
      <textarea id={field} rows={7} autoFocus readOnly={pending} value={draft}
        aria-invalid={!!fieldError} aria-describedby={fieldError ? `${field}-hint ${field}-error` : `${field}-hint`}
        onChange={event => {
          const text = event.currentTarget.value;
          const value = mode === 'cells' ? text.replace(/\r\n?/gu, '\n') : text;
          setDrafts(current => ({ ...current, [mode]: value }));
          setSubmitError('');
        }}/>
      <p id={`${field}-hint`} className="field-hint">
        {mode === 'lines' ? <>{t('Collez ou saisissez jusqu’à {notes} idées de {noteLength} caractères chacune. Certains symboles comptent double.', { notes: stickyBatchLimits.notes, noteLength: stickyBatchLimits.noteLength })}</>
          : <>{t('Copiez les cellules dans votre tableur, puis collez-les ici. Chaque cellule renseignée devient un post-it et les cellules vides gardent leur place.')}</>}
      </p>
      {fieldError && <p id={`${field}-error`} className="form-error" role="alert">{fieldError}</p>}
    </div>
    {!parsed.issue && <div className="sticky-batch-preview">
      <p role="status">{plural(count, '{count} post-it à créer', '{count} post-it à créer', { count })}</p>
      {parsed.mode === 'cells' && parsed.layout && <small>
        {plural(parsed.layout.rows, '1 ligne', '{count} lignes', { count: parsed.layout.rows })} × {plural(parsed.layout.columns, '1 colonne', '{count} colonnes', { count: parsed.layout.columns })}
      </small>}
      {count > 0 && <ul role="list" aria-label={parsed.mode === 'lines' ? t('Aperçu des post-it') : t('Aperçu des cellules')}>
        {parsed.mode === 'lines' ? parsed.notes.slice(0, previewCount).map((note, index) => <li key={index}>{previewText(note)}</li>)
          : parsed.layout?.cells.slice(0, previewCount).map(cell => <li key={`${cell.row}-${cell.column}`} className="sticky-batch-cell">
            <span className="sticky-batch-cell-position">{t('Ligne {row}, colonne {column}', { row: cell.row + 1, column: cell.column + 1 })}</span>
            <span>{previewText(cell.text)}</span>
          </li>)}
      </ul>}
      {count > previewCount && <small>{parsed.mode === 'lines' ? t('Les {count} premiers post-it sont affichés.', { count: previewCount })
        : t('Les {count} premières cellules renseignées sont affichées.', { count: previewCount })}</small>}
    </div>}
    {!canCreate && <p className="field-hint" role="status">{unavailable ?? t('La création est indisponible pour le moment.')}</p>}
    {pending && <p className="field-hint" role="status">{t('Création des post-it en cours…')}</p>}
    {submitError && <p className="form-error" role="alert">{submitError}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={pending}
        onClick={() => { if (!inFlight.current) { writing.done(); onClose(); } }}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={pending || !canSubmit}>{t('Créer les post-it')}</button>
    </div>
  </form>;
}
