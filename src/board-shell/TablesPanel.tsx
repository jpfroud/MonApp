import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PlacementPreview from './PlacementPreview';
import ToolPanel from './ToolPanel';

export type TablesPanelChoice = 'table' | 'dynamic' | 'free' | 'grid' | 'planner';

const choices = [
  { kind: 'table', label: 'Tableau' },
  { kind: 'dynamic', label: 'Tableau dynamique' },
  { kind: 'free', label: 'Zone libre' },
  { kind: 'grid', label: 'Zone en grille' },
  { kind: 'planner', label: 'Planificateur' },
] as const satisfies readonly { kind: TablesPanelChoice; label: string }[];

export default function TablesPanel({ available, place, surface, close }: {
  available: (kind: TablesPanelChoice) => boolean;
  place: PlaceChoice<TablesPanelChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const { preview, handlers } = usePlacementDrag(place, { allowed: available });
  return <ToolPanel id="tables-panel" title="Tableaux et zones" className="tables-panel" close={close}
    hint="Structurez en tableau, ou regroupez du contenu dans une zone pour le déplacer d’un bloc.">
    <div className="tool-panel__body tool-panel__tiles" onKeyDown={navigateChoiceGrid}>
      {choices.filter(({ kind }) => available(kind)).map(({ kind, label }) =>
        <button type="button" key={kind} className="tool-tile" data-kind={kind} {...handlers(kind)}>
          <span className="tool-tile__art" aria-hidden="true">{Array.from({ length: kind === 'table' || kind === 'dynamic' ? 9 : kind === 'grid' || kind === 'planner' ? 6 : 3 }, (_, index) => <i key={index}/>)}</span>
          <span>{label}</span>
        </button>)}
    </div>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--area"/>
  </ToolPanel>;
}
