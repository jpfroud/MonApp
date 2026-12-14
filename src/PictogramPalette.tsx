import { ChevronLeft, ChevronRight, Pipette, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { usePlacementDrag, type PlaceChoice } from './use-placement-drag';
import './pictogram-palette.css';

type Catalog = typeof import('./pictograms');
export type PictogramChoice = { url: string; label: string };
const swatches = [
  ['Encre', '#243e52'], ['Sarcelle', '#087b74'], ['Bleu', '#2664d7'], ['Violet', '#7742c8'],
  ['Corail', '#d03a54'], ['Ambre', '#b9600a'], ['Blanc', '#ffffff'],
];
const columns = 6;
const perPage = columns * 3;

function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>();
  useEffect(() => {
    let active = true;
    void import('./pictograms').then(module => { if (active) setCatalog(module); }, () => { if (active) setCatalog(null); });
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
  const catalog = useCatalog();
  // Retire controls pressed before a remote edit, including an identical replacement.
  const [binding, setBinding] = useState({ target, version: 0 });
  if (binding.target !== target) setBinding({ target, version: binding.version + 1 });
  const match = useMemo(() => catalog?.identifyPictogram(url), [catalog, url]);
  if (!catalog || !match) return null;
  return <Swatches key={binding.version} color={match.color} change={color => {
    if (color !== match.color) apply(catalog.pictogramUrl(match.pictogram, color));
  }}/>;
}

export default function PictogramPalette({ controls, place, close }: {
  controls: HTMLElement; place: PlaceChoice<PictogramChoice>; close: (focus: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [color, setColor] = useState(swatches[0][1]);
  const catalog = useCatalog();
  const results = useMemo(() => catalog?.searchPictograms(query) ?? [], [catalog, query]);
  const pages = Math.ceil(results.length / perPage);
  const choices = useMemo(() => catalog ? results.slice(page * perPage, (page + 1) * perPage)
    .map(icon => ({ label: icon.label, url: catalog.pictogramUrl(icon, color) })) : [], [catalog, results, page, color]);
  const { preview, handlers, cancel } = usePlacementDrag(place);

  useLayoutEffect(() => {
    // Don't obscure the choices with a phone keyboard until the user asks to type.
    if (!window.matchMedia('(pointer: coarse)').matches) search.current?.focus({ preventScroll: true });
    else root.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        cancel();
        close(false);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [close, cancel]);

  function filter(value: string) {
    setQuery(value);
    setPage(0);
  }

  return <>
    {createPortal(<div className="pictogram-palette" ref={root} tabIndex={-1} role="group" aria-label="Pictogrammes"
      onMouseDown={event => {
        if (event.button !== 0 || !(event.target instanceof Element)) return;
        const button = event.target.closest('button');
        if (button) {
          event.preventDefault();
          button.focus({ preventScroll: true });
        }
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if ((event.key === 'Backspace' || event.key === 'Delete') && event.target !== search.current) event.preventDefault();
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
          close(true);
        }
      }}>
      <div className="pictogram-palette__header"><strong>Pictogrammes</strong><span>Cliquer ou glisser</span>
        <button type="button" className="icon-button" aria-label="Fermer les pictogrammes" title="Fermer (Échap)" onClick={() => close(true)}>
          <X size={16} aria-hidden="true"/>
        </button>
      </div>
      <div className="pictogram-palette__search">
        <Search size={16} aria-hidden="true"/>
        <input ref={search} type="search" aria-label="Rechercher un pictogramme" placeholder="Idée, équipe, risque…"
          value={query} onChange={event => filter(event.target.value)} onKeyDown={event => {
            if (event.nativeEvent.isComposing || !choices.length) return;
            if (event.key === 'Enter' && !event.repeat) {
              event.preventDefault();
              place(choices[0], undefined, true);
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              root.current?.querySelector<HTMLButtonElement>('.pictogram-grid button')?.focus();
            }
          }}/>
        {query && <button type="button" className="icon-button" aria-label="Effacer la recherche" onClick={() => {
          filter('');
          search.current?.focus();
        }}><X size={15} aria-hidden="true"/></button>}
      </div>
      <Swatches color={color} change={setColor}/>
      <div className="pictogram-grid" data-light={color === '#ffffff' || undefined} onKeyDown={event => {
        const delta = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns } as Record<string, number>)[event.key];
        if (!delta) return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
        const next = buttons.findIndex(button => button === event.target) + delta;
        if (next < 0 && event.key === 'ArrowUp') search.current?.focus();
        else buttons[next]?.focus();
      }}>
        {choices.map(choice => <button type="button" key={choice.label} aria-label={choice.label}
          title={choice.label} {...handlers(choice)}>
          <img alt="" src={choice.url} width={26} height={26} draggable={false}/>
        </button>)}
        {!choices.length && <p role="status">{catalog === null ? 'Catalogue indisponible. Rouvrez les pictogrammes.'
          : catalog ? 'Aucun pictogramme trouvé.' : 'Chargement…'}</p>}
      </div>
      <div className="pictogram-palette__footer">
        <span role="status">{results.length === 1 ? '1 résultat' : results.length + ' résultats'}</span>
        {pages > 1 && <>
          <button type="button" className="icon-button" aria-label="Page précédente" disabled={!page}
            onClick={() => setPage(page - 1)}><ChevronLeft size={17} aria-hidden="true"/></button>
          <span aria-live="polite">{page + 1} / {pages}</span>
          <button type="button" className="icon-button" aria-label="Page suivante" disabled={page === pages - 1}
            onClick={() => setPage(page + 1)}><ChevronRight size={17} aria-hidden="true"/></button>
        </>}
      </div>
    </div>, controls)}
    {preview && <img className="pictogram-preview" alt="" draggable={false} src={preview.choice.url}
      style={{ left: preview.x, top: preview.y, width: preview.width, height: preview.height }}/>}
  </>;
}
