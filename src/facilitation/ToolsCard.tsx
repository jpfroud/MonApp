import { useRef, type ReactNode } from 'react';
import { participantTools, type ParticipantToolId } from '../../server/participant-tools.mjs';
import type { WorkshopToolsSelection } from '../../server/workshop-tools.mjs';
import { hiddenTools } from './participant-limits';
import { t } from '../i18n/text.ts';

/** Outil de la barre, dans son ordre. */
export type ParticipantTool = { id: ParticipantToolId; label: string; icon: ReactNode };
export type ToolsCardProps = {
  state: WorkshopToolsSelection;
  busy: boolean;
  canSet: boolean;
  tools: ParticipantTool[];
  change: (next: WorkshopToolsSelection) => void;
};

type Box = 'shapes' | 'images' | 'drawing';
/** Cases d’un serveur qui ne distingue pas encore chaque outil. */
const boxes: { id: Box; label: string }[] = [
  { id: 'shapes', label: t('Formes et cartes mentales') },
  { id: 'images', label: t('Images et icônes') },
  { id: 'drawing', label: t('Dessin') },
];

/** Barre d’outils des participants : chaque choix s’enregistre aussitôt et l’aperçu montre la barre obtenue. */
export default function ToolsCard({ state, busy, canSet, tools, change }: ToolsCardProps) {
  const { active, images, drawing, shapes, hidden } = state;
  const current: WorkshopToolsSelection = { active, images, drawing, ...(shapes !== undefined && { shapes }), ...(hidden && { hidden }) };
  // « Limites levées » n’a de sens qu’après des limites.
  const limited = useRef(false);
  limited.current ||= active;
  const removed = hiddenTools({ ...state, version: 0 });
  const offer = (id: ParticipantToolId, offered: boolean) => change({ ...current,
    hidden: participantTools.filter(tool => tool === id ? !offered : hidden?.includes(tool)) });

  return <div className="facilitation-form" aria-busy={busy}>
    <label className="facilitation-switch"><span>{t('Limiter les outils')}</span>
      <input type="checkbox" role="switch" data-initial-focus checked={active} disabled={!canSet} onChange={event => change({ ...current, active: event.target.checked })}/></label>
    <p className="field-hint">{t('Les participants ne voient que les outils cochés. Les personnes qui animent les gardent tous.')}</p>
    <fieldset className="facilitation-choices" disabled={!canSet}>
      <legend>{t('Outils proposés')}</legend>
      {hidden ? tools.map(({ id, label, icon }) => <label key={id}>
        <input type="checkbox" checked={!hidden.includes(id)} onChange={event => offer(id, event.target.checked)}/>{icon}{label}</label>)
        : boxes.filter(({ id }) => state[id] !== undefined).map(({ id, label }) => <label key={id}>
          <input type="checkbox" checked={state[id]} onChange={event => change({ ...current, [id]: event.target.checked })}/>{label}</label>)}
    </fieldset>
    <div className="facilitation-preview" role="group" aria-label={t('Aperçu de la barre des participants')}>
      <span aria-hidden="true">{t('Aperçu')}</span>
      <ul>{tools.filter(({ id }) => !removed.includes(id)).map(({ id, label, icon }) => <li key={id} title={label}>{icon}<span className="sr-only">{label}</span></li>)}</ul>
      {removed.length === tools.length && <p>{t('Aucun outil de création')}</p>}
    </div>
    <p className="field-hint" role="status">{busy ? t('Enregistrement…') : !canSet ? t('Réglage disponible une fois le tableau en direct.')
      : active ? t('Limites appliquées. Dupliquer un objet déjà posé reste possible.') : limited.current ? t('Limites levées. Vos choix sont gardés pour la prochaine fois.') : ''}</p>
  </div>;
}
