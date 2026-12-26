import { useMemo, useRef, useState } from 'react';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import type { BoardBackground } from '../board-background';
import { objectLabel } from '../board-panels/ObjectRow';
import { emptySearch, findObjects, isSearching, searchScene, textQuery, type BoardSearch } from '../board-panels/search-filters';
import { connectionLineBounds, isConnectionLine } from '../connection-line';
import type { BoardObject, CameraCommand } from '../model';

const pageSize = 48;
/** Un invité n’a ni copie liée à suivre ni liste des auteurs : il cherche dans ce que sa page affiche, et rien d’autre. */
const noCopies: ReadonlySet<string> = new Set();
const noSources = new Map<string, never>();

/** Recherche d’un visiteur, toute dans sa page : aucun mot cherché ne part au serveur. */
export function useVisitorSearch({ available, objects, formats, background, selectedIds, select, show, compact, focusCanvas }: {
  /** Faux pendant un vote ou une présentation : le volet s’efface et revient ensuite. */
  available: boolean;
  /** Ce que l’invité voit : une étape masquée n’y est pas. */
  objects: BoardObject[];
  formats: ReadonlyMap<string, BoardLabelTextFormat>;
  background: BoardBackground;
  selectedIds: readonly string[];
  select: (ids: string[]) => void;
  show: (action: CameraCommand['action'], extra: Partial<CameraCommand>) => void;
  /** Au téléphone, le volet couvre le tableau : il laisse la place à l’objet montré. */
  compact: boolean;
  focusCanvas: () => void;
}) {
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState(emptySearch);
  const [page, setPage] = useState(1);
  const field = useRef<HTMLInputElement>(null);
  const open = opened && available;
  const scene = useMemo(() => open ? searchScene({ objects: objects.filter(object => object.opacity !== 0), linkedCopyIds: noCopies, syncedCopies: noSources, textFormats: formats, background }) : undefined,
    [background, formats, objects, open]);
  const searching = isSearching(search);
  const found = useMemo(() => !scene ? [] : searching ? findObjects(scene, search, textQuery(search, false), undefined, objectLabel) : scene.objects,
    [scene, search, searching]);
  const matches = useMemo(() => open && searching ? found.map(({ id }) => id) : [], [found, open, searching]);
  const matchIds = useMemo(() => matches.length ? new Set(matches) : undefined, [matches]);
  const count = Math.max(1, Math.ceil(found.length / pageSize));
  const current = Math.min(page, count);
  const index = searching && selectedIds.length === 1 ? found.findIndex(({ id }) => id === selectedIds[0]) : -1;

  function close() {
    setOpened(false);
    focusCanvas();
  }
  function choose(id: string) {
    const object = objects.find(item => item.id === id);
    if (!object) return;
    select([id]);
    show('center', { bounds: isConnectionLine(object) ? connectionLineBounds(object, new Map(objects.map(item => [item.id, item]))) : object });
  }
  /** Choisi dans la liste, un objet laisse le volet ouvert, sauf au téléphone. */
  function pick(id: string) {
    choose(id);
    if (compact) close();
  }
  function reveal(id: string) {
    choose(id);
    if (compact) close();
    else focusCanvas();
  }
  function step(direction: -1 | 1) {
    if (!found.length) return;
    const next = index < 0 ? direction === 1 ? 0 : found.length - 1 : (index + direction + found.length) % found.length;
    choose(found[next].id);
    setPage(Math.floor(next / pageSize) + 1);
  }

  return { open, field, search, scene, matchIds, found, shown: found.slice((current - 1) * pageSize, current * pageSize), pick, reveal,
    pages: { current, count, show: setPage },
    start: () => {
      setOpened(true);
      // Déjà ouvert, le volet reprend le clavier et propose de remplacer le texte cherché.
      field.current?.focus();
      field.current?.select();
    },
    hide: () => setOpened(false), close,
    change: (patch: Partial<BoardSearch>) => { setSearch(previous => ({ ...previous, ...patch })); setPage(1); },
    results: { total: found.length, index, step: searching && found.length ? step : undefined,
      enter: (direction: -1 | 1) => { if (!searching || !found.length) return; if (found.length === 1 && compact) reveal(found[0].id); else step(direction); },
      selectAll: matches.length ? () => {
        select(matches);
        show('selection', { selectionIds: matches });
        if (compact) close();
      } : undefined } };
}
export type VisitorSearching = ReturnType<typeof useVisitorSearch>;
