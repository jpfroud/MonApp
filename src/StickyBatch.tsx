import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { parseStickyBatch, stickyBatchLimits, type StickyBatchIssue } from './sticky-batch';
import { parseStickyCellBatch, type StickyCellIssue, type StickyCellLayout } from './sticky-cell-batch';
import './sticky-batch.css';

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
  if (issue.kind === 'input-too-long') return 'La saisie dépasse 65 536 caractères. Répartissez les idées en plusieurs lots.';
  if (issue.kind === 'note-too-long') return `La ligne ${issue.line} dépasse ${stickyBatchLimits.noteLength} caractères. Raccourcissez cette idée.`;
  return `Le lot dépasse ${stickyBatchLimits.notes} notes. Répartissez les idées en plusieurs lots.`;
}

function explainCellIssue(issue: StickyCellIssue) {
  switch (issue.kind) {
    case 'input-too-long': return 'La saisie dépasse 65 536 caractères. Collez une plage plus petite.';
    case 'malformed': return 'Le tableau collé est illisible. Copiez de nouveau les cellules depuis le tableur.';
    case 'grid-too-large': return 'La grille est trop grande. Collez une plage avec moins de lignes ou de colonnes.';
    case 'too-many-notes': return `La plage contient plus de ${stickyBatchLimits.notes} cellules renseignées. Choisissez une plage plus petite.`;
    case 'note-too-long': return `La cellule ligne ${issue.row + 1}, colonne ${issue.column + 1} dépasse ${stickyBatchLimits.noteLength} caractères.`;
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
        setSubmitError(cause instanceof Error && cause.message ? cause.message : 'La création des notes a échoué. Réessayez.');
      }
    } finally {
      if (inFlight.current === attempt) {
        inFlight.current = null;
        setPending(false);
        if (accepted) onClose();
      }
    }
  }

  return <form className="stack-form sticky-batch" onSubmit={submit}>
    <label>Format des données
      <select value={mode} disabled={pending} onChange={event => {
        setMode(event.currentTarget.value === 'cells' ? 'cells' : 'lines');
        setSubmitError('');
      }}>
        <option value="lines">Une idée par ligne</option>
        <option value="cells">Cellules d’un tableur</option>
      </select>
    </label>
    <div className="sticky-batch-field">
      <label htmlFor={field}>{mode === 'lines' ? 'Une idée par ligne' : 'Cellules du tableur'}</label>
      <textarea id={field} rows={7} autoFocus readOnly={pending} value={draft}
        aria-invalid={!!fieldError} aria-describedby={fieldError ? `${field}-hint ${field}-error` : `${field}-hint`}
        onChange={event => {
          const text = event.currentTarget.value;
          const value = mode === 'cells' ? text.replace(/\r\n?/gu, '\n') : text;
          setDrafts(current => ({ ...current, [mode]: value }));
          setSubmitError('');
        }}/>
      <p id={`${field}-hint`} className="field-hint">
        {mode === 'lines' ? <>Collez ou saisissez jusqu’à {stickyBatchLimits.notes} idées de {stickyBatchLimits.noteLength} caractères chacune.
          {' '}Certains symboles comptent double.</>
          : <>Copiez les cellules dans votre tableur, puis collez-les ici. Chaque cellule renseignée devient une note et les cellules vides gardent leur place.</>}
      </p>
      {fieldError && <p id={`${field}-error`} className="form-error" role="alert">{fieldError}</p>}
    </div>
    {!parsed.issue && <div className="sticky-batch-preview">
      <p role="status">{count} {count > 1 ? 'notes à créer' : 'note à créer'}</p>
      {parsed.mode === 'cells' && parsed.layout && <small>
        {parsed.layout.rows} {parsed.layout.rows === 1 ? 'ligne' : 'lignes'} × {parsed.layout.columns} {parsed.layout.columns === 1 ? 'colonne' : 'colonnes'}
      </small>}
      {count > 0 && <ul role="list" aria-label={parsed.mode === 'lines' ? 'Aperçu des notes' : 'Aperçu des cellules'}>
        {parsed.mode === 'lines' ? parsed.notes.slice(0, previewCount).map((note, index) => <li key={index}>{previewText(note)}</li>)
          : parsed.layout?.cells.slice(0, previewCount).map(cell => <li key={`${cell.row}-${cell.column}`} className="sticky-batch-cell">
            <span className="sticky-batch-cell-position">Ligne {cell.row + 1}, colonne {cell.column + 1}</span>
            <span>{previewText(cell.text)}</span>
          </li>)}
      </ul>}
      {count > previewCount && <small>{parsed.mode === 'lines' ? `Les ${previewCount} premières notes sont affichées.`
        : `Les ${previewCount} premières cellules renseignées sont affichées.`}</small>}
    </div>}
    {!canCreate && <p className="field-hint" role="status">{unavailable ?? 'La création est indisponible pour le moment.'}</p>}
    {pending && <p className="field-hint" role="status">Création des notes en cours…</p>}
    {submitError && <p className="form-error" role="alert">{submitError}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={pending}
        onClick={() => { if (!inFlight.current) onClose(); }}>Annuler</button>
      <button type="submit" className="button button-primary" disabled={pending || !canSubmit}>Créer les notes</button>
    </div>
  </form>;
}
