import './presentation.css';

export type PresentationOutlineState = {
  version: string;
  steps: { id: string; generation: number }[];
};

type Props = {
  rows: (PresentationOutlineState['steps'][number] & { text?: string })[];
  loading: boolean;
  busy: boolean;
  canEdit: boolean;
  present?: boolean;
  error?: string;
  onOpen: (id: string, generation: number) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
};

function outlineLabel(text?: string) {
  const label = text?.trim().replace(/\s+/gu, ' ') || 'Post-it sans texte';
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

export default function PresentationOutline({ rows, loading, busy, canEdit, present, error, onOpen, onRemove, onRetry }: Props) {
  if (loading) return <p className="field-hint" role="status">Chargement du plan de présentation…</p>;
  if (error) return <div className="presentation-sequence">
    <p className="form-error" role="alert">{error}</p>
    <div><button type="button" className="button button-secondary" disabled={busy} onClick={onRetry}>Réessayer</button></div>
  </div>;

  const action = present ? 'Présenter' : 'Cadrer';
  return <div className="presentation-sequence">
    {busy && <p className="field-hint" role="status">Mise à jour du plan…</p>}
    {rows.length ? <ol className="presentation-sequence-list" role="list" aria-label="Post-it du plan de présentation" aria-busy={busy}>
      {rows.map(({ id, generation, text }) => {
        const label = outlineLabel(text);
        return <li key={JSON.stringify([id, generation])}>
          <div className="presentation-sequence-name"><strong>{label}</strong></div>
          <div className="presentation-sequence-controls">
            <button type="button" className="button button-secondary" aria-label={`${action} ${label}`}
              disabled={busy} onClick={() => onOpen(id, generation)}>{action}</button>
            {canEdit && <button type="button" className="button button-secondary" aria-label={`Retirer ${label}`}
              disabled={busy} onClick={() => onRemove(id)}>Retirer</button>}
          </div>
        </li>;
      })}
    </ol> : !busy && <p className="field-hint" role="status">Aucun post-it dans le plan de présentation.</p>}
  </div>;
}
