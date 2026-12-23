import { Pipette } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { namesItsIcon, pictogramColor, recolorPictogram } from '../../server/icons/color.mjs';
import type Browser from '../icon-library/IconBrowser';
import type { IconList, PictogramChoice } from '../icon-library/IconBrowser';
import ColorControl from '../object-bar/ColorControl';
import { useSpaceColors } from '../SpaceColors';
import type { PlaceChoice } from '../use-placement-drag';
import PanelSearch from './PanelSearch';
import ToolPanel from './ToolPanel';
import './icons-panel.css';

export type { PictogramChoice };
export const defaultPictogramColor = '#243e52';
const swatches = [
  ['Encre', defaultPictogramColor], ['Sarcelle', '#087b74'], ['Bleu', '#2664d7'], ['Violet', '#7742c8'],
  ['Corail', '#d03a54'], ['Ambre', '#b9600a'], ['Blanc', '#ffffff'],
];

function Swatches({ color, change }: { color: string; change: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const spaceColors = useSpaceColors();
  useLayoutEffect(() => {
    const field = input.current!;
    if (document.activeElement !== field) field.value = color;
    // The native change event commits once, on validation of the system picker.
    const commit = () => { if (field.value !== color) change(field.value); };
    field.addEventListener('change', commit);
    return () => field.removeEventListener('change', commit);
  }, [change, color]);
  return <><div className="pictogram-colors" role="group" aria-label="Couleur du pictogramme">
    {swatches.map(([label, value]) => <button key={value} type="button" aria-label={'Couleur ' + label} title={label}
      aria-pressed={value === color} style={{ '--pigment': value } as CSSProperties} onClick={() => change(value)}/>)}
    <label title="Couleur personnalisée" style={{ '--pigment': color } as CSSProperties}
      data-custom={!swatches.some(([, value]) => value === color) || undefined}>
      <Pipette aria-hidden="true" size={16}/>
      <input type="color" ref={input} aria-label="Couleur personnalisée du pictogramme" defaultValue={color}/>
    </label>
  </div>
  {spaceColors.length > 0 && <div className="pictogram-colors pictogram-colors--space" role="group" aria-label="Couleurs de l’espace">
    <strong>Couleurs de l’espace</strong>
    {spaceColors.map(value => <button key={value} type="button" aria-label={`Couleur de l’espace ${value}`} title={value}
      aria-pressed={value === color} style={{ '--pigment': value } as CSSProperties} onClick={() => change(value)}/>)}
  </div>}</>;
}

/** Couleur d’une icône posée. `library` : le serveur connaît toute la bibliothèque, et pas seulement les 81 premières icônes. */
export function PictogramColors({ target: { url }, library, apply }: {
  target: { url: string };
  library: boolean;
  apply: (next: string) => void;
}) {
  const color = useMemo(() => pictogramColor(url), [url]);
  if (!color || !library && namesItsIcon(url)) return null;
  return <ColorControl id="icon-color" label="Couleur du pictogramme" kind="fill" value={color}
    choose={next => apply(recolorPictogram(url, next))}/>;
}

export default function IconsPanel({ place, surface, close }: {
  place: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const list = useRef<IconList>(null);
  const [query, setQuery] = useState('');
  /** Entrée demande la première icône trouvée. Elle se pose à l’arrivée de son tracé, sauf si la recherche change avant. */
  const [entered, setEntered] = useState(false);
  const [color, setColor] = useState(defaultPictogramColor);
  /** La bibliothèque se charge à l’ouverture : `undefined` pendant ce temps, `null` en cas d’échec. */
  const [IconBrowser, setIconBrowser] = useState<typeof Browser | null>();
  useEffect(() => {
    let active = true;
    void import('../icon-library/IconBrowser').then(module => { if (active) setIconBrowser(() => module.default); },
      () => { if (active) setIconBrowser(null); });
    return () => { active = false; };
  }, []);

  return <ToolPanel id="icons-panel" title="Icônes" label="Pictogrammes" className="icons-panel" closeLabel="Fermer les pictogrammes" close={close}
    hint={<><span className="icons-panel__mouse">Cherchez une icône, puis glissez-la ou cliquez dessus.</span>
      <span className="icons-panel__touch">Touchez une icône pour l’ajouter. Maintenez-la pour la glisser.</span></>}>
    <PanelSearch label="Rechercher un pictogramme" placeholder="Idée, équipe, risque…" value={query} change={value => {
      setQuery(value);
      setEntered(false);
    }} onKeyDown={event => {
      if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (event.key === 'ArrowDown') list.current?.focusFirst();
      else if (!event.repeat) setEntered(true);
    }}/>
    <Swatches color={color} change={setColor}/>
    {IconBrowser ? <IconBrowser ref={list} query={query} entered={entered} settle={() => setEntered(false)} color={color} place={place} surface={surface}/>
      : <div className="tool-panel__body"><p className="tool-panel__empty" role="status">
        {IconBrowser === null ? 'Catalogue indisponible. Rouvrez les icônes ou rechargez la page.' : 'Chargement…'}</p></div>}
  </ToolPanel>;
}
