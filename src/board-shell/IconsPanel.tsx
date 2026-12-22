import { Pipette } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PanelSearch from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import ToolPanel from './ToolPanel';
import './icons-panel.css';

type Catalog = typeof import('../pictograms');
export type PictogramChoice = { url: string; label: string };
const swatches = [
  ['Encre', '#243e52'], ['Sarcelle', '#087b74'], ['Bleu', '#2664d7'], ['Violet', '#7742c8'],
  ['Corail', '#d03a54'], ['Ambre', '#b9600a'], ['Blanc', '#ffffff'],
];

/** Catalogue chargé à la demande : `undefined` pendant le chargement, `null` en cas d’échec. */
export function usePictogramCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>();
  useEffect(() => {
    let active = true;
    void import('../pictograms').then(module => { if (active) setCatalog(module); }, () => { if (active) setCatalog(null); });
    return () => { active = false; };
  }, []);
  return catalog;
}

function Swatches({ color, change }: { color: string; change: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const field = input.current!;
    if (document.activeElement !== field) field.value = color;
    // The native change event commits once, on validation of the system picker.
    const commit = () => { if (field.value !== color) change(field.value); };
    field.addEventListener('change', commit);
    return () => field.removeEventListener('change', commit);
  }, [change, color]);
  return <div className="pictogram-colors" role="group" aria-label="Couleur du pictogramme">
    {swatches.map(([label, value]) => <button key={value} type="button" aria-label={'Couleur ' + label} title={label}
      aria-pressed={value === color} style={{ '--pigment': value } as CSSProperties} onClick={() => change(value)}/>)}
    <label title="Couleur personnalisée" style={{ '--pigment': color } as CSSProperties}
      data-custom={!swatches.some(([, value]) => value === color) || undefined}>
      <Pipette aria-hidden="true" size={16}/>
      <input type="color" ref={input} aria-label="Couleur personnalisée du pictogramme" defaultValue={color}/>
    </label>
  </div>;
}

export function PictogramColors({ target, apply }: { target: { url: string }; apply: (next: string) => void }) {
  const { url } = target;
  const catalog = usePictogramCatalog();
  // Retire controls pressed before a remote edit, including an identical replacement.
  const [binding, setBinding] = useState({ target, version: 0 });
  if (binding.target !== target) setBinding({ target, version: binding.version + 1 });
  const match = useMemo(() => catalog?.identifyPictogram(url), [catalog, url]);
  if (!catalog || !match) return null;
  return <Swatches key={binding.version} color={match.color} change={color => {
    if (color !== match.color) apply(catalog.pictogramUrl(match.pictogram, color));
  }}/>;
}

export default function IconsPanel({ place, surface, close }: {
  place: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [color, setColor] = useState(swatches[0][1]);
  const catalog = usePictogramCatalog();
  const choices = useMemo(() => catalog?.searchPictograms(query)
    .map(icon => ({ label: icon.label, url: catalog.pictogramUrl(icon, color) })) ?? [], [catalog, query, color]);
  const { preview, handlers } = usePlacementDrag(place);

  return <ToolPanel id="icons-panel" title="Icônes" label="Pictogrammes" className="icons-panel" closeLabel="Fermer les pictogrammes" close={close}
    hint="Cherchez une icône, puis glissez-la ou cliquez dessus.">
    <PanelSearch label="Rechercher un pictogramme" placeholder="Idée, équipe, risque…" value={query} change={setQuery} onKeyDown={event => {
      if (!choices.length) return;
      if (event.key === 'Enter' && !event.repeat) {
        event.preventDefault();
        place(choices[0], undefined, true);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        grid.current?.querySelector('button')?.focus();
      }
    }}/>
    <Swatches color={color} change={setColor}/>
    <div className="tool-panel__body">
      <div ref={grid} className="icons-panel__grid" data-light={color === '#ffffff' || undefined} onKeyDown={navigateChoiceGrid}>
        {choices.map(choice => <button type="button" key={choice.label} aria-label={choice.label} title={choice.label} {...handlers(choice)}>
          <img alt="" src={choice.url} width={34} height={34} draggable={false}/>
        </button>)}
      </div>
      {!choices.length && <p className="tool-panel__empty" role="status">{catalog === null ? 'Catalogue indisponible. Rouvrez les icônes.'
        : catalog ? 'Aucune icône trouvée.' : 'Chargement…'}</p>}
    </div>
    <span className="sr-only" role="status">{catalog && query ? choices.length === 1 ? '1 résultat' : `${choices.length} résultats` : ''}</span>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--icon">
      {preview && <img alt="" src={preview.choice.url}/>}
    </PlacementPreview>
  </ToolPanel>;
}
