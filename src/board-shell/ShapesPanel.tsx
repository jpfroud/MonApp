import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { LineArrow, LineRoute } from '../model';
import { shapeSections, type ShapeChoice } from '../shape-options';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PanelSearch, { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import ShapeIcon from './ShapeIcon';
import ToolPanel from './ToolPanel';

export type ConnectorChoice = { id: string; label: string; lineRoute: LineRoute; lineEndArrow: LineArrow };
export type ShapePanelChoice = ShapeChoice | ConnectorChoice;

export const connectorChoices: readonly ConnectorChoice[] = [
  { id: 'line', label: 'Ligne', lineRoute: 'straight', lineEndArrow: 'none' },
  { id: 'arrow', label: 'Flèche droite', lineRoute: 'straight', lineEndArrow: 'arrow' },
  { id: 'elbow', label: 'Connecteur coudé', lineRoute: 'elbow', lineEndArrow: 'arrow' },
  { id: 'curve', label: 'Connecteur courbe', lineRoute: 'curve', lineEndArrow: 'arrow' },
];

const connectorPaths: Record<string, string> = {
  line: 'M6 28 28 6', arrow: 'M6 28 27 7', elbow: 'M5 27h11V8h12', curve: 'M5 28C22 28 11 7 27 7',
};
const connectorHeads: Record<string, string> = { arrow: 'M18 7h9v9', elbow: 'm23 3 5 5-5 5', curve: 'm22 2 5 5-5 5' };

function ConnectorIcon({ id }: { id: string }) {
  return <svg className="shape-icon" viewBox="0 0 34 34" width={34} height={34} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={connectorPaths[id]}/>{connectorHeads[id] && <path d={connectorHeads[id]}/>}
  </svg>;
}

export const isConnectorChoice = (choice: ShapePanelChoice): choice is ConnectorChoice => 'lineRoute' in choice;

export default function ShapesPanel({ place, surface, active, close }: {
  place: PlaceChoice<ShapePanelChoice>;
  surface: HTMLElement | null;
  /** Connecteur armé : le prochain glisser sur le canevas le trace. */
  active?: string;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const { preview, handlers } = usePlacementDrag(place);
  const connectors = connectorChoices.filter(({ label }) => matchesSearch(`${label} connecteur lien`, query));
  const sections = shapeSections.map(section => ({ ...section,
    choices: section.choices.filter(({ label }) => matchesSearch(`${label} ${section.label}`, query)) })).filter(section => section.choices.length);
  const previewShape = preview && !isConnectorChoice(preview.choice) ? preview.choice : undefined;
  return <ToolPanel id="shapes-panel" title="Formes et connecteurs" className="shapes-panel" close={close}
    hint="Reliez vos idées et dessinez vos schémas.">
    <PanelSearch label="Rechercher une forme" placeholder="Rechercher une forme" value={query} change={setQuery}/>
    <div className="tool-panel__body">
      {connectors.length > 0 && <details className="tool-panel__section" open>
        <summary>Connecteurs<ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="tool-panel__grid" role="group" aria-label="Connecteurs" onKeyDown={navigateChoiceGrid}>
          {connectors.map(connector => <button key={connector.id} type="button" aria-label={connector.label} title={connector.label}
            aria-pressed={active === connector.id} {...handlers(connector)}><ConnectorIcon id={connector.id}/></button>)}
        </div>
      </details>}
      {sections.map((section, index) => <details key={section.id} className="tool-panel__section" open={index === 0 || Boolean(query) || undefined}>
        <summary>{section.label}<ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="tool-panel__grid" role="group" aria-label={section.label} onKeyDown={navigateChoiceGrid}>
          {section.choices.map(shape => <button key={shape.label} type="button" aria-label={shape.label} title={shape.label} {...handlers(shape)}>
            <ShapeIcon shape={shape.shape} w={shape.w} h={shape.h}/>
          </button>)}
        </div>
      </details>)}
      {!connectors.length && !sections.length && <p className="tool-panel__empty" role="status">Aucune forme trouvée.</p>}
    </div>
    <PlacementPreview surface={surface} box={preview} className={previewShape ? 'placement-preview--shape' : 'placement-preview--connector'}>
      {previewShape && <ShapeIcon shape={previewShape.shape} w={previewShape.w} h={previewShape.h}/>}
    </PlacementPreview>
  </ToolPanel>;
}
