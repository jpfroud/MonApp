import type { ReactNode } from 'react';
import type { WorkshopToolsSelection } from '../../server/workshop-tools.mjs';

type Limit = 'shapes' | 'images' | 'drawing';
/** Outils de la barre, dans son ordre ; `limit` désigne ceux que l’animation peut retirer. */
export type ParticipantTool = { id: string; label: string; icon: ReactNode; limit?: Limit };
export type ToolsCardProps = {
  state: WorkshopToolsSelection;
  busy: boolean;
  canSet: boolean;
  tools: ParticipantTool[];
  change: (next: WorkshopToolsSelection) => void;
};

const limits: { id: Limit; label: string }[] = [
  { id: 'shapes', label: 'Formes et cartes mentales' },
  { id: 'images', label: 'Images et icônes' },
  { id: 'drawing', label: 'Dessin' },
];

/** Barre d’outils des participants : chaque choix s’enregistre aussitôt et l’aperçu montre la barre obtenue. */
export default function ToolsCard({ state, busy, canSet, tools, change }: ToolsCardProps) {
  function edit(key: Limit | 'active', enabled: boolean) {
    const { active, images, drawing, shapes } = state;
    change({ active, images, drawing, ...(shapes !== undefined && { shapes }), [key]: enabled });
  }
  const shown = (limit?: Limit) => !state.active || !limit || state[limit] !== false;

  return <div className="facilitation-form" aria-busy={busy}>
    <label className="facilitation-switch"><span>Limiter les outils</span>
      <input type="checkbox" role="switch" data-initial-focus checked={state.active} disabled={!canSet} onChange={event => edit('active', event.target.checked)}/></label>
    <p className="field-hint">Les participants ne voient que les outils cochés. Vous gardez tous les vôtres.</p>
    <fieldset className="facilitation-choices" disabled={!canSet}>
      <legend>Outils proposés</legend>
      {limits.filter(({ id }) => state[id] !== undefined).map(({ id, label }) => <label key={id}>
        <input type="checkbox" checked={state[id]} onChange={event => edit(id, event.target.checked)}/>{label}</label>)}
      <p className="field-hint">Toujours proposés : {tools.filter(tool => !tool.limit).map(tool => tool.label.toLocaleLowerCase('fr')).join(', ')}.</p>
    </fieldset>
    <div className="facilitation-preview" role="group" aria-label="Aperçu de la barre des participants">
      <span aria-hidden="true">Aperçu</span>
      <ul>{tools.filter(tool => shown(tool.limit)).map(({ id, label, icon }) => <li key={id} title={label}>{icon}<span className="sr-only">{label}</span></li>)}</ul>
    </div>
    <p className="field-hint" role="status">{busy ? 'Enregistrement…' : !canSet ? 'Réglage disponible une fois le tableau en direct.' : state.active ? 'Limites appliquées.' : 'Limites levées. Vos choix sont conservés.'}</p>
  </div>;
}
