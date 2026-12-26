import { EllipsisVertical, LibraryBig, PencilLine, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import { navigateByPlace } from '../board-shell/grid-navigation';
import PanelSearch, { matchesSearch } from '../board-shell/PanelSearch';
import PlacementPreview from '../board-shell/PlacementPreview';
import ToolPanel from '../board-shell/ToolPanel';
import { useIconDrag } from '../icon-library/use-icon-drag';
import { Dialog } from '../ui';
import type { PlaceChoice } from '../use-placement-drag';
import { drawLibraryItem, forgetLibraryItem, isGone, knownDrawing, libraryMessage, listLibrary, removeLibraryItem, renameLibraryItem, type LibraryItem } from './library-data';
import { librarySceneLimits } from './library-scene';
import './content-library.css';
import { plural, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Le dessin se charge quand la tuile approche de l’écran. */
function Drawing({ accountId, item }: { accountId: string; item: LibraryItem }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [drawing, setDrawing] = useState(() => knownDrawing(accountId, item.id));
  useEffect(() => {
    const element = frame.current;
    if (drawing || !element) return;
    let shown = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      drawLibraryItem(accountId, item).then(next => { if (shown) setDrawing(next); }, () => { /* Poser ce contenu le relit et dit pourquoi il manque. */ });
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
  return <Dialog title={t('Renommer le contenu')} initialFocus={field} dismissible={!busy} onClose={close}>
    <form className="stack-form" onSubmit={rename}>
      <label>{t('Nom')}<input ref={field} name="name" required maxLength={librarySceneLimits.name} defaultValue={item.name} autoComplete="off" onFocus={event => event.currentTarget.select()}/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>{t('Annuler')}</button>
        <button className="button button-primary" disabled={busy}>{busy ? t('Enregistrement…') : t('Enregistrer')}</button></div>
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
  return <Dialog title={t('Retirer « {name} » ?', { name: item.name })} initialFocus={cancel} dismissible={!busy} onClose={close}>
    <p>{t('Ce contenu disparaît de votre bibliothèque. Les copies déjà posées restent sur leurs tableaux.')}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button-secondary" ref={cancel} disabled={busy} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={busy} onClick={() => void confirm()}>{busy ? t('Retrait…') : t('Retirer')}</button></div>
  </Dialog>;
}

/** Contenus gardés par la personne connectée : un clic les pose au centre, un glisser à l’endroit choisi. */
export default function LibraryPanel({ accountId, place, surface, close }: {
  accountId: string;
  place: PlaceChoice<LibraryItem>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const [items, setItems] = useState<LibraryItem[]>();
  const [restricted, setRestricted] = useState(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ item: LibraryItem; anchor: HTMLButtonElement }>();
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'remove'; item: LibraryItem }>();
  const [announcement, setAnnouncement] = useState('');
  const grid = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController>(undefined);
  const menuButton = useRef<HTMLButtonElement>(undefined);
  /** Contenu qui recevra le clavier une fois la fenêtre refermée. */
  const returnTo = useRef<{ id?: string }>(undefined);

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
    setAnnouncement(t('Ce contenu n’est plus dans votre bibliothèque.'));
  }

  async function rename(item: LibraryItem, name: string) {
    try {
      const renamed = await renameLibraryItem(accountId, item.id, name, lifetime.current!.signal);
      setItems(current => current?.map(entry => entry.id === item.id ? renamed : entry));
      setAnnouncement(t('Contenu renommé « {name} ».', { name: renamed.name }));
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
    setAnnouncement(t('« {name} » retiré de votre bibliothèque.', { name: item.name }));
    returnTo.current = { id: next?.id };
    setDialog(undefined);
  }

  // La taille vient avec la liste ; le dessin arrive parfois pendant le glisser.
  const drawing = preview && knownDrawing(accountId, preview.choice.id);
  const scale = drawing ? (preview.width + preview.height) / (preview.choice.w + preview.choice.h) || 0 : 0;
  const [margin, band] = drawing ? [drawing.margin * scale, drawing.band * scale] : [0, 0];
  return <><ToolPanel id="library-panel" title={t('Bibliothèque de contenu')} className="library-panel" close={close}
    hint={items?.length ? <><span className="library-panel__mouse">{t('Cliquez sur un contenu pour le poser, ou glissez-le sur le tableau.')}</span>
      <span className="library-panel__touch">{t('Touchez un contenu pour le poser. Maintenez-le pour le glisser.')}</span></> : undefined}>
    {Boolean(items?.length) && <PanelSearch ref={search} label={t('Rechercher dans la bibliothèque')} placeholder={t('Nom du contenu')} value={query} change={value => { setQuery(value); setAnnouncement(''); }} onKeyDown={event => {
      if (event.key !== 'ArrowDown' || !found.length) return;
      event.preventDefault();
      focusTile();
    }}/>}
    <div className="tool-panel__body">
      {error && <div className="library-panel__error" role="alert"><p>{error}</p>
        <button type="button" className="button button-secondary" onClick={() => {
          setAttempt(value => value + 1);
          focusTile();
        }}>{t('Réessayer')}</button></div>}
      {!items && !error && <p className="tool-panel__empty" role="status">{t('Chargement…')}</p>}
      {items && !items.length && <div className="library-panel__welcome">
        <LibraryBig size={30} aria-hidden="true"/>
        <p><strong>{t('Retrouvez ici ce que vous réutilisez.')}</strong></p>
        <p>{rich('Dans le menu d’un objet du tableau, choisissez {add}, puis {library}.', { add: <strong>{t('Ajouter à')}</strong>, library: <strong>{t('Bibliothèque de contenu')}</strong> })}</p>
        <p>{t('Votre bibliothèque est personnelle et vous suit dans tous vos tableaux.')}</p>
      </div>}
      {Boolean(items?.length) && !found.length && <p className="tool-panel__empty">{t('Aucun contenu ne porte ce nom.')}</p>}
      <ul ref={grid} className="library-panel__grid" aria-label={t('Contenus enregistrés')} hidden={!found.length}
        onKeyDown={event => navigateByPlace(event, '[data-library-item]')}>
        {found.map(item => <li key={item.id} className="library-tile">
          <button type="button" className="library-tile__choice" data-library-item={item.id} title={item.name}
            data-held={held?.id === item.id || undefined}
            aria-label={`${item.name}, ${plural(item.objects, '1 objet', '{count} objets', { count: item.objects })}`} {...handlers(item)}>
            <Drawing accountId={accountId} item={item}/>
            <span className="library-tile__name">{item.name}</span>
          </button>
          <button type="button" className="library-tile__more" aria-label={t('Actions pour {name}', { name: item.name })} title={t('Actions')} aria-haspopup="menu" aria-expanded={menu?.item.id === item.id}
            onClick={event => {
              cancel();
              const anchor = menuButton.current = event.currentTarget;
              setMenu(current => current?.item.id === item.id ? undefined : { item, anchor });
            }}><EllipsisVertical size={17} aria-hidden="true"/></button>
        </li>)}
      </ul>
      {restricted > 0 && <p className="library-panel__note">{plural(restricted, 'Un contenu vient d’une organisation qui demande de vous identifier de nouveau.',
        '{count} contenus viennent d’une organisation qui demande de vous identifier de nouveau.', { count: restricted })}</p>}
    </div>
    <span className="sr-only" role="status">{announcement || (query && items ? plural(found.length, '1 résultat', '{count} résultats', { count: found.length }) : '')}</span>
    {menu && <BoardContextMenu anchor={menu.anchor} align="start" downward label={t('Actions pour {name}', { name: menu.item.name })} close={restoreFocus => {
      setMenu(undefined);
      if (restoreFocus) menu.anchor.focus({ preventScroll: true });
    }} actions={[
      { group: t('Contenu'), label: t('Renommer'), icon: <PencilLine size={16}/>, run: () => setDialog({ kind: 'rename', item: menu.item }) },
      { group: t('Contenu'), label: t('Retirer de la bibliothèque'), icon: <Trash2 size={16}/>, danger: true, run: () => setDialog({ kind: 'remove', item: menu.item }) },
    ]}/>}
    <PlacementPreview surface={surface} className="placement-preview--area library-preview"
      box={preview && { x: preview.x - margin, y: preview.y - margin - band, width: preview.width + 2 * margin, height: preview.height + band + 2 * margin }}>
      {drawing?.image && <img alt="" src={drawing.image}/>}
    </PlacementPreview>
  </ToolPanel>
  {dialog?.kind === 'rename' && <RenameItem item={dialog.item} save={name => rename(dialog.item, name)} close={leaveDialog}/>}
  {dialog?.kind === 'remove' && <RemoveItem item={dialog.item} remove={() => remove(dialog.item)} close={leaveDialog}/>}</>;
}
