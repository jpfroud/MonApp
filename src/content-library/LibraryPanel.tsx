import { EllipsisVertical, LibraryBig, PencilLine, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import PanelSearch, { matchesSearch } from '../board-shell/PanelSearch';
import PlacementPreview from '../board-shell/PlacementPreview';
import ToolPanel from '../board-shell/ToolPanel';
import { useIconDrag } from '../icon-library/use-icon-drag';
import { Dialog } from '../ui';
import type { PlaceChoice } from '../use-placement-drag';
import { drawLibraryItem, forgetLibraryItem, isGone, knownDrawing, libraryMessage, listLibrary, removeLibraryItem, renameLibraryItem,
  type LibraryDrawing, type LibraryItem } from './library-data';
import { librarySceneLimits } from './library-scene';
import './content-library.css';

export type LibraryChoice = LibraryItem & LibraryDrawing;

/** Le dessin se charge quand la tuile approche de l’écran. */
function Drawing({ accountId, item, loaded }: { accountId: string; item: LibraryItem; loaded: (drawing: LibraryDrawing) => void }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [drawing, setDrawing] = useState(() => knownDrawing(accountId, item.id));
  const report = useRef(loaded);
  useLayoutEffect(() => { report.current = loaded; });
  useEffect(() => {
    const element = frame.current;
    if (drawing || !element) return;
    let shown = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      drawLibraryItem(accountId, item).then(next => { if (shown) { setDrawing(next); report.current(next); } }, () => { /* Un clic relit le contenu et dit pourquoi il manque. */ });
    }, { rootMargin: '120px' });
    observer.observe(element);
    return () => { shown = false; observer.disconnect(); };
  }, [accountId, drawing, item]);
  return <span ref={frame} className="library-tile__art" aria-hidden="true" data-loading={!drawing || undefined}>
    {drawing?.image ? <img alt="" src={drawing.image} draggable={false}/> : drawing && <LibraryBig size={26}/>}
  </span>;
}

function RenameItem({ item, save, close }: { item: LibraryItem; save: (name: string) => Promise<void>; close: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = field.current!.value.trim();
    if (busy || !name) return;
    if (name === item.name) { close(); return; }
    setBusy(true);
    setError('');
    try { await save(name); } catch (failure) { setError(libraryMessage(failure)); setBusy(false); }
  }
  return <Dialog title="Renommer le contenu" initialFocus={field} dismissible={!busy} onClose={close}>
    <form className="stack-form" onSubmit={rename}>
      <label>Nom<input ref={field} name="name" required maxLength={librarySceneLimits.name} defaultValue={item.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </form>
  </Dialog>;
}

function RemoveItem({ item, remove, close }: { item: LibraryItem; remove: () => Promise<void>; close: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try { await remove(); } catch (failure) { setError(libraryMessage(failure)); setBusy(false); }
  }
  return <Dialog title={`Retirer « ${item.name} » ?`} initialFocus={cancel} dismissible={!busy} onClose={close}>
    <p>Ce contenu disparaît de votre bibliothèque. Les copies déjà posées restent sur leurs tableaux.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button-secondary" ref={cancel} disabled={busy} onClick={close}>Annuler</button>
      <button type="button" className="button button-danger" disabled={busy} onClick={() => void confirm()}>{busy ? 'Retrait…' : 'Retirer'}</button></div>
  </Dialog>;
}

/** Contenus gardés par la personne connectée : un clic les pose au centre, un glisser à l’endroit choisi. */
export default function LibraryPanel({ accountId, place, surface, close }: {
  accountId: string;
  place: PlaceChoice<LibraryChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const [items, setItems] = useState<LibraryItem[]>();
  const [restricted, setRestricted] = useState(0);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [drawings, setDrawings] = useState<ReadonlyMap<string, LibraryDrawing>>(new Map());
  /** Contenu choisi avant d’être lu. */
  const [reading, setReading] = useState<string>();
  const [menu, setMenu] = useState<{ item: LibraryItem; anchor: HTMLButtonElement }>();
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'remove'; item: LibraryItem }>();
  const [announcement, setAnnouncement] = useState('');
  const grid = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController>(undefined);
  const clicked = useRef<string>(undefined);
  const menuButton = useRef<HTMLButtonElement>(undefined);
  /** Contenu qui recevra le clavier une fois la fenêtre refermée. */
  const returnTo = useRef<{ id?: string }>(undefined);
  const pose = useRef(place);
  useLayoutEffect(() => { pose.current = place; });

  useEffect(() => {
    const controller = lifetime.current = new AbortController();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const reading = new AbortController();
    setError('');
    listLibrary(accountId, reading.signal).then(({ items, restricted = 0 }) => {
      if (reading.signal.aborted) return;
      setItems(items);
      setRestricted(restricted);
    }, failure => { if (!reading.signal.aborted) setError(libraryMessage(failure)); });
    return () => reading.abort();
  }, [accountId, attempt]);

  const found = useMemo(() => items?.filter(({ name }) => matchesSearch(name, query)) ?? [], [items, query]);
  const { preview, held, handlers, cancel } = useIconDrag(grid, place, { suspended: Boolean(menu || dialog) });
  const pointer = (item: LibraryItem) => {
    const drawing = drawings.get(item.id) ?? knownDrawing(accountId, item.id);
    return drawing ? handlers({ ...item, ...drawing }) : { onClick: () => void placeOnceRead(item) };
  };
  const focusTile = (id?: string) => {
    const tiles = [...grid.current?.querySelectorAll<HTMLButtonElement>('[data-library-item]') ?? []];
    (tiles.find(tile => tile.dataset.libraryItem === id) ?? tiles[0] ?? search.current ?? grid.current?.closest<HTMLElement>('.tool-panel'))?.focus();
  };
  useEffect(() => {
    if (dialog || !returnTo.current) return;
    focusTile(returnTo.current.id);
    returnTo.current = undefined;
  });
  const leaveDialog = () => {
    setDialog(undefined);
    menuButton.current?.focus({ preventScroll: true });
  };
  function gone(id: string) {
    forgetLibraryItem(id);
    setItems(current => current?.filter(item => item.id !== id));
    setAnnouncement('Ce contenu n’est plus dans votre bibliothèque.');
  }

  /** La place d’un contenu n’est connue qu’une fois lu : un clic trop tôt attend sa lecture. */
  async function placeOnceRead(item: LibraryItem) {
    const { signal } = lifetime.current!;
    clicked.current = item.id;
    setReading(item.id);
    setProblem('');
    setAnnouncement('');
    try {
      const drawing = await drawLibraryItem(accountId, item);
      if (!signal.aborted && clicked.current === item.id) pose.current({ ...item, ...drawing }, undefined, true);
    } catch (failure) {
      if (signal.aborted || clicked.current !== item.id) return;
      if (isGone(failure)) gone(item.id);
      setProblem(libraryMessage(failure));
    }
    if (!signal.aborted && clicked.current === item.id) setReading(undefined);
  }

  async function rename(item: LibraryItem, name: string) {
    try {
      const renamed = await renameLibraryItem(accountId, item.id, name, lifetime.current!.signal);
      setItems(current => current?.map(entry => entry.id === item.id ? renamed : entry));
      setAnnouncement(`Contenu renommé « ${renamed.name} ».`);
    } catch (failure) {
      if (!isGone(failure)) throw failure;
      gone(item.id);
    }
    returnTo.current = item;
    setDialog(undefined);
  }

  async function remove(item: LibraryItem) {
    const index = found.findIndex(({ id }) => id === item.id);
    const next = found[index + 1] ?? found[index - 1];
    try { await removeLibraryItem(accountId, item.id, lifetime.current!.signal); }
    catch (failure) { if (!isGone(failure)) throw failure; }
    gone(item.id);
    setAnnouncement(`« ${item.name} » retiré de votre bibliothèque.`);
    returnTo.current = { id: next?.id };
    setDialog(undefined);
  }

  const margin = preview ? preview.choice.margin * preview.width / preview.choice.w : 0;
  return <><ToolPanel id="library-panel" title="Bibliothèque de contenu" className="library-panel" close={close}
    hint={items?.length ? <><span className="library-panel__mouse">Cliquez sur un contenu pour le poser, ou glissez-le sur le tableau.</span>
      <span className="library-panel__touch">Touchez un contenu pour le poser. Maintenez-le pour le glisser.</span></> : undefined}>
    {Boolean(items?.length) && <PanelSearch ref={search} label="Rechercher dans la bibliothèque" placeholder="Nom du contenu" value={query} change={value => { setQuery(value); setAnnouncement(''); }} onKeyDown={event => {
      if (event.key !== 'ArrowDown' || !found.length) return;
      event.preventDefault();
      focusTile();
    }}/>}
    <div className="tool-panel__body">
      {error && <div className="library-panel__error" role="alert"><p>{error}</p>
        <button type="button" className="button button-secondary" onClick={() => {
          setAttempt(value => value + 1);
          focusTile();
        }}>Réessayer</button></div>}
      {problem && <p className="library-panel__problem" role="alert">{problem}</p>}
      {!items && !error && <p className="tool-panel__empty" role="status">Chargement…</p>}
      {items && !items.length && <div className="library-panel__welcome">
        <LibraryBig size={30} aria-hidden="true"/>
        <p><strong>Retrouvez ici ce que vous réutilisez.</strong></p>
        <p>Dans le menu d’un objet du tableau, choisissez <strong>Ajouter à</strong>, puis <strong>Bibliothèque de contenu</strong>.</p>
        <p>Votre bibliothèque est personnelle et vous suit dans tous vos tableaux.</p>
      </div>}
      {Boolean(items?.length) && !found.length && <p className="tool-panel__empty">Aucun contenu ne porte ce nom.</p>}
      <ul ref={grid} className="library-panel__grid" aria-label="Contenus enregistrés" hidden={!found.length}
        onKeyDown={event => navigateChoiceGrid(event, '[data-library-item]')}>
        {found.map(item => <li key={item.id} className="library-tile">
          <button type="button" className="library-tile__choice" data-library-item={item.id} title={item.name}
            aria-busy={reading === item.id || undefined} data-held={held?.id === item.id || undefined}
            aria-label={`${item.name}, ${item.objects === 1 ? '1 objet' : `${item.objects} objets`}`} {...pointer(item)}>
            <Drawing accountId={accountId} item={item} loaded={drawing => setDrawings(current => new Map(current).set(item.id, drawing))}/>
            <span className="library-tile__name">{item.name}</span>
          </button>
          <button type="button" className="library-tile__more" aria-label={`Actions pour ${item.name}`} title="Actions" aria-haspopup="menu" aria-expanded={menu?.item.id === item.id}
            onClick={event => {
              cancel();
              const anchor = menuButton.current = event.currentTarget;
              setMenu(current => current?.item.id === item.id ? undefined : { item, anchor });
            }}><EllipsisVertical size={17} aria-hidden="true"/></button>
        </li>)}
      </ul>
      {restricted > 0 && <p className="library-panel__note">{restricted === 1 ? 'Un contenu vient d’une organisation qui demande de vous identifier de nouveau.'
        : `${restricted} contenus viennent d’une organisation qui demande de vous identifier de nouveau.`}</p>}
    </div>
    <span className="sr-only" role="status">{reading ? 'Lecture du contenu…' : announcement || (query && items ? found.length === 1 ? '1 résultat' : `${found.length} résultats` : '')}</span>
    {menu && <BoardContextMenu anchor={menu.anchor} align="start" downward label={`Actions pour ${menu.item.name}`} close={restoreFocus => {
      setMenu(undefined);
      if (restoreFocus) menu.anchor.focus({ preventScroll: true });
    }} actions={[
      { group: 'Contenu', label: 'Renommer', icon: <PencilLine size={16}/>, run: () => setDialog({ kind: 'rename', item: menu.item }) },
      { group: 'Contenu', label: 'Retirer de la bibliothèque', icon: <Trash2 size={16}/>, danger: true, run: () => setDialog({ kind: 'remove', item: menu.item }) },
    ]}/>}
    <PlacementPreview surface={surface} className="placement-preview--area library-preview"
      box={preview && { x: preview.x - margin, y: preview.y - margin, width: preview.width + 2 * margin, height: preview.height + 2 * margin }}>
      {preview?.choice.image && <img alt="" src={preview.choice.image}/>}
    </PlacementPreview>
  </ToolPanel>
  {dialog?.kind === 'rename' && <RenameItem item={dialog.item} save={name => rename(dialog.item, name)} close={leaveDialog}/>}
  {dialog?.kind === 'remove' && <RemoveItem item={dialog.item} remove={() => remove(dialog.item)} close={leaveDialog}/>}</>;
}
