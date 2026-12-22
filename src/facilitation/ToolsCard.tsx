import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { WorkshopToolsSelection, WorkshopToolsState } from '../../server/workshop-tools.mjs';

type Limit = 'shapes' | 'images' | 'drawing';
/** Outils de la barre, dans son ordre ; `limit` désigne ceux que l’animation peut retirer. */
export type ParticipantTool = { id: string; label: string; icon: ReactNode; limit?: Limit };
export type ToolsCardProps = {
  state: WorkshopToolsState;
  canSet: boolean;
  tools: ParticipantTool[];
  save: (next: WorkshopToolsSelection, expectedVersion: number) => Promise<void>;
};

const limits: { id: Limit; label: string }[] = [
  { id: 'shapes', label: 'Formes et cartes mentales' },
  { id: 'images', label: 'Images et icônes' },
  { id: 'drawing', label: 'Dessin' },
];
const differs = (draft: WorkshopToolsSelection, state: WorkshopToolsState) => draft.active !== state.active || draft.images !== state.images
  || draft.drawing !== state.drawing || draft.shapes !== state.shapes;

/** Barre d’outils des participants : chaque choix s’enregistre aussitôt et l’aperçu montre la barre obtenue. */
export default function ToolsCard({ state, canSet, tools, save }: ToolsCardProps) {
  const [draft, setDraft] = useState<WorkshopToolsSelection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const displayed = draft ?? state;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!draft || busy) return;
    if (!differs(draft, state)) { setDraft(undefined); return; }
    setBusy(true);
    save(draft, state.version).catch(failure => {
      if (!mounted.current) return;
      setDraft(undefined);
      setError(failure instanceof Error ? failure.message : 'Le réglage n’a pas pu être enregistré.');
    }).finally(() => { if (mounted.current) setBusy(false); });
  }, [draft, busy, state, save]);

  function edit(key: Limit | 'active', enabled: boolean) {
    const { active, images, drawing, shapes } = displayed;
    setError('');
    setDraft({ active, images, drawing, ...(shapes !== undefined && { shapes }), [key]: enabled });
  }
  const shown = (limit?: Limit) => !displayed.active || !limit || displayed[limit] !== false;

  return <div className="facilitation-form" aria-busy={busy}>
    <label className="facilitation-switch"><span>Limiter les outils</span>
      <input type="checkbox" role="switch" data-initial-focus checked={displayed.active} disabled={!canSet} onChange={event => edit('active', event.target.checked)}/></label>
    <p className="field-hint">Les participants ne voient que les outils cochés. Vous gardez tous les vôtres.</p>
    <fieldset className="facilitation-choices" disabled={!canSet}>
      <legend>Outils proposés</legend>
      {limits.filter(({ id }) => displayed[id] !== undefined).map(({ id, label }) => <label key={id}>
        <input type="checkbox" checked={displayed[id]} onChange={event => edit(id, event.target.checked)}/>{label}</label>)}
      <p className="field-hint">Toujours proposés : {tools.filter(tool => !tool.limit).map(tool => tool.label.toLocaleLowerCase('fr')).join(', ')}.</p>
    </fieldset>
    <div className="facilitation-preview" role="group" aria-label="Aperçu de la barre des participants">
      <span aria-hidden="true">Aperçu</span>
      <ul>{tools.filter(tool => shown(tool.limit)).map(({ id, label, icon }) => <li key={id} title={label}>{icon}<span className="sr-only">{label}</span></li>)}</ul>
    </div>
    <p className="field-hint" role="status">{busy ? 'Enregistrement…' : !canSet ? 'Réglage disponible une fois le tableau en direct.' : displayed.active ? 'Limites appliquées.' : 'Limites levées. Vos choix sont conservés.'}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
