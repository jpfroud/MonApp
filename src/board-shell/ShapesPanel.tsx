import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { PictogramChoice } from '../icon-library/IconBrowser';
import type { CanvasProps } from '../model';
import { offeredShapes, shapeSections, type ShapeChoice } from '../shape-options';
import { arrowWords, connectorWords, shapeWords } from '../shape-words';
import { useIconDrag } from '../icon-library/use-icon-drag';
import type { PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import type InfrastructureSectionType from './InfrastructureSection';
import PanelSearch, { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import ShapeIcon from './ShapeIcon';
import ToolPanel from './ToolPanel';
import { t } from '../i18n/text.ts';

export type ConnectorChoice = { id: string; label: string; style: NonNullable<CanvasProps['connectorStyle']> };
export type ShapePanelChoice = ShapeChoice | ConnectorChoice;

export const connectorChoices: readonly ConnectorChoice[] = [
  { id: 'line', label: t('Ligne'), style: { lineRoute: 'straight', lineEndArrow: 'none' } },
  { id: 'arrow', label: t('Flèche droite'), style: { lineRoute: 'straight', lineEndArrow: 'arrow' } },
  { id: 'elbow', label: t('Connecteur coudé'), style: { lineRoute: 'elbow', lineEndArrow: 'arrow' } },
  { id: 'curve', label: t('Connecteur courbe'), style: { lineRoute: 'curve', lineEndArrow: 'arrow' } },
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

/** Seul l’interrupteur bascule, pas sa ligne : éteint par mégarde, ce réglage retirait les points sans rien dire. */
function ConnectionPointsSwitch({ enabled, change }: { enabled: boolean; change: (enabled: boolean) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [hidden, setHidden] = useState(false);
  const choose = (next: boolean) => { change(next); setHidden(!next); };
  return <>
    <div className="tool-panel__switch" title={t('Quatre points entourent l’objet sélectionné : glissez-en un pour tracer un connecteur.')}>
      <span id={id}>{t('Points de connexion')}</span>
      <input ref={input} type="checkbox" role="switch" aria-labelledby={id} checked={enabled} onChange={event => choose(event.target.checked)}/>
    </div>
    <div role="status">{hidden && !enabled && <p className="tool-panel__undo"><span>{t('Les points ne paraissent plus autour des objets.')}</span>
      <button type="button" onClick={() => { choose(true); input.current?.focus(); }}>{t('Annuler')}</button></p>}</div>
  </>;
}

export const isConnectorChoice = (choice: ShapePanelChoice): choice is ConnectorChoice => 'style' in choice;

export default function ShapesPanel({ place, placeIcon, surface, active, figures = false, connectionPoints, close }: {
  place: PlaceChoice<ShapePanelChoice>;
  /** Pose un symbole d’infrastructure, qui est une icône ; absent quand les icônes ne sont pas proposées. */
  placeIcon?: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  /** Connecteur armé : le prochain glisser sur le canevas le trace. */
  active?: string;
  /** Bulles, cylindre et nuage : le serveur les annonce. */
  figures?: boolean;
  connectionPoints?: { enabled: boolean; change: (enabled: boolean) => void };
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [symbolsFound, setSymbolsFound] = useState(false);
  const [Infrastructure, setInfrastructure] = useState<typeof InfrastructureSectionType>();
  useEffect(() => {
    let active = true;
    // Sans cette section, le reste du volet sert encore.
    void import('./InfrastructureSection').then(module => { if (active) setInfrastructure(() => module.default); }, () => {});
    return () => { active = false; };
  }, []);
  const list = useRef<HTMLDivElement>(null);
  const { preview, held, handlers } = useIconDrag(list, place);
  const connectors = connectorChoices.filter(({ label, style }) =>
    matchesSearch(`${label} ${connectorWords} ${style.lineEndArrow === 'none' ? '' : arrowWords}`, query));
  const sections = shapeSections.map(section => ({ ...section,
    choices: offeredShapes(section.choices, figures).filter(({ label, shape }) => matchesSearch(`${label} ${section.label} ${shapeWords[shape] ?? ''}`, query)) })).filter(section => section.choices.length);
  const previewShape = preview && !isConnectorChoice(preview.choice) ? preview.choice : undefined;
  return <ToolPanel id="shapes-panel" title={t('Formes et connecteurs')} className="shapes-panel" ref={list} close={close}
    hint={t('Reliez vos idées et dessinez vos schémas.')}>
    <PanelSearch label={t('Rechercher une forme')} placeholder={t('Rechercher une forme')} value={query} change={setQuery}/>
    <div className="tool-panel__body">
      {connectors.length > 0 && <details className="tool-panel__section" open>
        <summary>{t('Connecteurs')}<ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="tool-panel__grid" role="group" aria-label={t('Connecteurs')} onKeyDown={navigateChoiceGrid}>
          {connectors.map(connector => <button key={connector.id} type="button" aria-label={connector.label} title={connector.label}
            aria-pressed={active === connector.id} data-held={held === connector || undefined} {...handlers(connector)}><ConnectorIcon id={connector.id}/></button>)}
        </div>
      </details>}
      {sections.map((section, index) => <details key={section.id} className="tool-panel__section" open={index === 0 || Boolean(query) || undefined}>
        <summary>{section.label}<ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="tool-panel__grid" role="group" aria-label={section.label} onKeyDown={navigateChoiceGrid}>
          {section.choices.map(shape => <button key={shape.label} type="button" aria-label={shape.label} title={shape.label} data-held={held === shape || undefined} {...handlers(shape)}>
            <ShapeIcon shape={shape.shape} w={shape.w} h={shape.h}/>
          </button>)}
        </div>
      </details>)}
      {Infrastructure && placeIcon && <Infrastructure list={list} query={query} place={placeIcon} surface={surface} found={setSymbolsFound}/>}
      {!connectors.length && !sections.length && !symbolsFound && <p className="tool-panel__empty" role="status">{t('Aucune forme trouvée.')}</p>}
    </div>
    {connectionPoints && <ConnectionPointsSwitch {...connectionPoints}/>}
    <PlacementPreview surface={surface} box={preview} className={previewShape ? 'placement-preview--shape' : 'placement-preview--connector'}>
      {previewShape && <ShapeIcon shape={previewShape.shape} w={previewShape.w} h={previewShape.h}/>}
    </PlacementPreview>
  </ToolPanel>;
}
