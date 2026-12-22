import { ChevronDown } from 'lucide-react';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { encodeIcon } from '../../server/icons/png.mjs';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import PlacementPreview from '../board-shell/PlacementPreview';
import { colorContrast } from '../canvas-object-style';
import type { PlaceChoice } from '../use-placement-drag';
import { commonIcons, iconCategories, type LibraryIcon } from './catalog';
import { iconPath, loadedPaths, loadPaths, onPathsLoaded } from './paths';
import { prepareSearch, searchIcons } from './search';
import { useIconDrag } from './use-icon-drag';

export type PictogramChoice = { url: string; label: string };
/** Ce que le champ de recherche commande à la liste. */
export type IconList = { focusFirst: () => void };
const pageSize = 60;
/** Fonds possibles des boutons d’icônes. */
const tiles = { light: '#f4f7fa', dark: '#526a7a' };

function IconDrawing({ id }: { id: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={iconPath(id)}/>
  </svg>;
}

function IconGrid({ label, icons, held, handlers }: {
  label: string;
  icons: readonly LibraryIcon[];
} & Pick<ReturnType<typeof useIconDrag<LibraryIcon>>, 'held' | 'handlers'>) {
  // Un seul arrêt de tabulation par grille : les flèches parcourent le reste.
  const [current, setCurrent] = useState(icons[0]);
  const stop = icons.includes(current) ? current : icons[0];
  return <div className="icons-panel__grid" role="group" aria-label={label} onKeyDown={navigateChoiceGrid}>
    {icons.map(icon => <button type="button" key={icon.id} aria-label={icon.label} title={icon.label} aria-disabled={!iconPath(icon.id) || undefined}
      data-held={icon === held || undefined} tabIndex={icon === stop ? 0 : -1} {...handlers(icon)} onFocus={() => setCurrent(icon)}>
      {iconPath(icon.id) && <IconDrawing id={icon.id}/>}
    </button>)}
  </div>;
}

/** Icônes courantes et catégories, ou résultats de la recherche. Chargé à l’ouverture du panneau ; les tracés suivent, une catégorie à la fois. */
export default function IconBrowser({ query, entered, settle, color, place, surface, ref }: {
  query: string;
  /** Vrai quand Entrée demande la première icône ; `settle` retire cette demande. */
  entered: boolean;
  settle: () => void;
  color: string;
  place: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  ref: Ref<IconList>;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<readonly string[]>([]);
  const [page, setPage] = useState({ query, limit: pageSize });
  const [incomplete, setIncomplete] = useState(false);
  useSyncExternalStore(onPathsLoaded, loadedPaths);

  const found = useMemo(() => query.trim() ? searchIcons(query) : undefined, [query]);
  const limit = page.query === query ? page.limit : pageSize;
  const shown = found?.icons.slice(0, limit);
  const shards = ['courantes', ...(shown ? new Set(shown.map(icon => icon.category)) : open)].join(' ');
  useEffect(() => {
    // Pendant la frappe, on attend un instant : « voiture » ne charge pas ce que « vo » aurait trouvé.
    // Entrée n’attend pas, et redemande ce qui n’a pas pu être chargé.
    let active = true;
    const timer = setTimeout(async () => {
      const results = await Promise.allSettled(shards.split(' ').map(loadPaths));
      if (!active) return;
      const failed = results.some(result => result.status === 'rejected');
      setIncomplete(failed);
      if (failed) settle();
    }, query && !entered ? 120 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, shards, entered]);
  useLayoutEffect(() => { body.current!.scrollTop = 0; }, [query]);
  useEffect(() => {
    const timer = setTimeout(prepareSearch, 300);
    return () => clearTimeout(timer);
  }, []);

  const placeIcon: PlaceChoice<LibraryIcon> = (icon, position, commit) => {
    const path = iconPath(icon.id);
    // L’image n’est calculée qu’au moment de poser l’icône.
    return path && place({ label: icon.label, url: commit ? encodeIcon(icon.id, path, color) : '' }, position, commit) || undefined;
  };
  const { preview, held, handlers } = useIconDrag(body, placeIcon);
  const first = found?.icons[0];
  const requested = entered && first && iconPath(first.id) ? first : undefined;
  useEffect(() => {
    if (!requested) return;
    settle();
    placeIcon(requested, undefined, true);
  }, [requested]);

  const buttons = () => body.current!.querySelectorAll<HTMLButtonElement>('.icons-panel__grid button');
  useImperativeHandle(ref, () => ({ focusFirst: () => buttons()[0]?.focus() }));
  function showMore() {
    settle();
    flushSync(() => setPage({ query, limit: limit + pageSize }));
    buttons()[limit]?.focus();
  }

  const count = found?.icons.length;
  const answer = !found ? '' : !count ? 'Aucune icône trouvée.' : found.near ? 'Aucune icône ne réunit tous ces mots. Voici les plus proches.'
    : count === 1 ? '1 résultat' : count + ' résultats';
  // Une couleur claire se voit mieux sur le fond foncé des boutons.
  const light = colorContrast(color, tiles.dark)! > colorContrast(color, tiles.light)!;
  return <>
    {incomplete && <p className="icons-panel__missing" role="alert">Des icônes n’ont pas pu être chargées. Rouvrez le panneau ou rechargez la page.</p>}
    <div ref={body} className="tool-panel__body" style={{ '--pigment': color, '--tile': light ? tiles.dark : tiles.light } as CSSProperties}>
      {/* Toujours présent : un lecteur d’écran n’annonce que ce qui change dans une zone déjà là. */}
      <p role="status" className={!found || count && !found.near ? 'sr-only' : count ? 'icons-panel__near' : 'tool-panel__empty'}>{answer}</p>
      {found ? <>
        {shown!.length > 0 && <IconGrid label="Résultats" icons={shown!} held={held} handlers={handlers}/>}
        {found.icons.length > limit && <button type="button" className="icons-panel__more" onClick={showMore}>Afficher plus d’icônes</button>}
      </> : <>
        <div className="tool-panel__group"><h3>Courantes</h3><IconGrid label="Courantes" icons={commonIcons} held={held} handlers={handlers}/></div>
        {iconCategories.map(({ id, label, icons }) => <details key={id} className="tool-panel__section" open={open.includes(id)} onToggle={event => {
          const opened = event.currentTarget.open;
          setOpen(ids => opened === ids.includes(id) ? ids : opened ? [...ids, id] : ids.filter(other => other !== id));
        }}>
          <summary>{label} <small>{icons.length}<span className="sr-only"> icônes</span></small><ChevronDown size={16} aria-hidden="true"/></summary>
          {open.includes(id) && <IconGrid label={label} icons={icons} held={held} handlers={handlers}/>}
        </details>)}
      </>}
    </div>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--icon" style={{ color }}>
      {preview && <IconDrawing id={preview.choice.id}/>}
    </PlacementPreview>
  </>;
}
