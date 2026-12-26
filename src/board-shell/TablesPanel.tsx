import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PlacementPreview from './PlacementPreview';
import ToolPanel from './ToolPanel';
import { t, tc } from '../i18n/text.ts';

export type TablesPanelChoice = 'table' | 'dynamic' | 'free' | 'grid' | 'planner';

/** Dans l’ordre de Mural ; la grille se choisit dans la barre de la zone et n’a de tuile que si le serveur ne sait pas changer une disposition. */
const choices = [
  { kind: 'free', label: t('Zone'), use: t('Réunissez du contenu et déplacez-le d’un bloc.') },
  { kind: 'dynamic', label: t('Tableau dynamique'), use: t('Suivez des tâches, des idées ou des décisions.') },
  { kind: 'table', label: tc('à cases', 'Tableau'), use: t('Écrivez dans des cases, ou rangez-y post-it et images.') },
  { kind: 'planner', label: t('Planificateur'), use: t('Suivez l’avancement, colonne par colonne.') },
  { kind: 'grid', label: t('Zone en grille'), use: t('Les post-it s’y rangent tout seuls.') },
] as const satisfies readonly { kind: TablesPanelChoice; label: string; use: string }[];

export default function TablesPanel({ available, place, surface, close }: {
  available: (kind: TablesPanelChoice) => boolean;
  place: PlaceChoice<TablesPanelChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const { preview, handlers } = usePlacementDrag(place, { allowed: available });
  return <ToolPanel id="tables-panel" title={t('Tableaux et zones')} className="tables-panel" close={close}>
    <div className="tool-panel__body tables-panel__cards" onKeyDown={navigateChoiceGrid}>
      {choices.filter(({ kind }) => available(kind)).map(({ kind, label, use }) =>
        <button type="button" key={kind} className="tool-tile" data-kind={kind} aria-label={label} aria-describedby={`tables-panel-${kind}`} {...handlers(kind)}>
          <span className="tool-tile__art" aria-hidden="true">{Array.from({ length: kind === 'table' || kind === 'dynamic' ? 9 : kind === 'grid' || kind === 'planner' ? 6 : 3 }, (_, index) => <i key={index}/>)}</span>
          <span className="tables-panel__text"><strong>{label}</strong><small id={`tables-panel-${kind}`}>{use}</small></span>
        </button>)}
    </div>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--area"/>
  </ToolPanel>;
}
