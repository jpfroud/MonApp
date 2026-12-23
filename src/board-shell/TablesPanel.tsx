import { useId } from 'react';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PlacementPreview from './PlacementPreview';
import ToolPanel from './ToolPanel';

export type TablesPanelChoice = 'table' | 'free' | 'grid' | 'planner';

const choices = [
  { kind: 'free', label: 'Zone libre', use: 'Regroupez des objets et déplacez-les ensemble.' },
  { kind: 'grid', label: 'Zone en grille', use: 'Les post-it s’y rangent tout seuls.' },
  { kind: 'table', label: 'Tableau', use: 'Comparez en lignes et en colonnes.' },
  { kind: 'planner', label: 'Planificateur', use: 'Suivez les tâches : à faire, en cours, fait.' },
] as const satisfies readonly { kind: TablesPanelChoice; label: string; use: string }[];

export default function TablesPanel({ available, place, surface, close }: {
  available: (kind: TablesPanelChoice) => boolean;
  place: PlaceChoice<TablesPanelChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const { preview, handlers } = usePlacementDrag(place, { allowed: available });
  const id = useId();
  return <ToolPanel id="tables-panel" title="Tableaux et zones" className="tables-panel" close={close}>
    <div className="tool-panel__body tool-panel__tiles" onKeyDown={navigateChoiceGrid}>
      {choices.filter(({ kind }) => available(kind)).map(({ kind, label, use }) =>
        <button type="button" key={kind} className="tool-tile" data-kind={kind}
          aria-labelledby={`${id}-${kind}`} aria-describedby={`${id}-${kind}-use`} {...handlers(kind)}>
          <span className="tool-tile__art" aria-hidden="true">{Array.from({ length: kind === 'table' ? 9 : kind === 'grid' || kind === 'planner' ? 6 : 3 }, (_, index) => <i key={index}/>)}</span>
          <span className="tool-tile__label"><b id={`${id}-${kind}`}>{label}</b><small id={`${id}-${kind}-use`}>{use}</small></span>
        </button>)}
    </div>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--area"/>
  </ToolPanel>;
}
