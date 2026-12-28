import { ArrowLeft, ChevronLeft, ChevronRight, Ellipsis, History, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { isBoardBackground, type BoardBackground } from '../board-background';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import NavigationBar from '../board-shell/NavigationBar';
import type { TagColors } from '../board-tags';
import { defaultBrushPresets } from '../brush-settings';
import type BoardCanvas from '../Canvas';
import { errorText } from '../error-text';
import type { ApiRequest, BoardObject, BoardVersion, BoardView, CameraCommand, Presence, Tool } from '../model';
import { DeleteVersionDialog, RenameVersionDialog } from './VersionDialogs';
import VersionTimeline from './VersionTimeline';
import { readVersion, type VersionContent } from './read-version';
import { recoveredScene, type RecoveredScene } from './recovered-scene';
import { datedVersionName, versionMoment, versionName } from './version-name';
import './version-history.css';
import { plural, t } from '../i18n/text.ts';

const idle = () => {};
const peers: Presence[] = [];
const cachedVersions = 5;
export const namedVersionLimit = 20;
type Kind = 'all' | 'manual' | 'automatic';
type Window = 'save' | 'copy' | 'details' | 'rename' | 'delete';

interface Props {
  Canvas: typeof BoardCanvas;
  boardId: string;
  accountId: string;
  request: ApiRequest;
  /** Tableau d’aujourd’hui : dernière position de la frise, et cadrage de départ. */
  live: { objects: BoardObject[]; background: BoardBackground | undefined; textFormats?: ReadonlyMap<string, BoardLabelTextFormat>; textBackgrounds?: ReadonlyMap<string, string>; view: BoardView; revision?: number };
  /** Une version garde le nom de ses étiquettes ; leur couleur est celle d’aujourd’hui. */
  tagColors?: TagColors;
  /** Change quand le serveur annonce une nouvelle liste de versions. */
  refresh: number;
  /** Vrai, ou pourquoi la récupération est éteinte. */
  canRecover: true | string;
  onRecover: (recovered: RecoveredScene) => void;
  onClose: () => void;
  restoreFocus?: HTMLElement | null;
  renderSave: (close: () => void, saved: () => void) => ReactNode;
  renderCopy: (version: BoardVersion, close: () => void) => ReactNode;
  renderDetails: (version: BoardVersion, close: () => void, copy: () => void) => ReactNode;
}

const momentarily = t('La version est momentanément indisponible.');
const unavailable = (error: unknown) => error !== null && typeof error === 'object' && 'status' in error && error.status === 404;

/** Historique plein écran : une frise en bas, la version choisie en lecture seule, et de quoi en reprendre des objets. */
export default function VersionHistory({ Canvas, boardId, accountId, request, live, tagColors, refresh, canRecover, onRecover, onClose, restoreFocus,
  renderSave, renderCopy, renderDetails }: Props) {
  const root = useRef<HTMLDialogElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [versions, setVersions] = useState<BoardVersion[]>();
  const [manage, setManage] = useState(false);
  const [listError, setListError] = useState('');
  const [reload, setReload] = useState(0);
  const [kind, setKind] = useState<Kind>('all');
  // Sans choix, la frise reste sur le tableau d’aujourd’hui.
  const [currentId, setCurrentId] = useState<string>();
  const [content, setContent] = useState<VersionContent>();
  const [contentError, setContentError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('select');
  // La frise s’ouvre sur ce que l’éditeur montrait ; la vue ne bouge plus d’une version à l’autre.
  const [camera, setCamera] = useState<CameraCommand>({ action: 'start', token: 1, view: live.view });
  const [zoom, setZoom] = useState(live.view.zoom);
  const [menu, setMenu] = useState<HTMLButtonElement>();
  const [open, setOpen] = useState<Window>();
  const [notice, setNotice] = useState('');
  const cache = useRef(new Map<string, VersionContent>());
  const missing = useRef(new Set<string>());

  useLayoutEffect(() => {
    const dialog = root.current;
    dialog?.showModal();
    slider.current?.focus({ preventScroll: true });
    return () => {
      if (dialog?.open) dialog.close();
      if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
    };
  }, [restoreFocus]);

  useEffect(() => {
    const controller = new AbortController();
    request<{ versions: BoardVersion[]; manage?: true }>(`/boards/${encodeURIComponent(boardId)}/versions`, 'GET', undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setVersions([...result.versions].reverse());
      setManage(result.manage === true);
      setListError('');
    }, error => { if (!controller.signal.aborted) setListError(errorText(error, momentarily)); });
    return () => controller.abort();
  }, [boardId, refresh, reload, request]);

  const automatic = versions?.some(version => version.kind === 'automatic') ?? false;
  const named = versions?.filter(version => version.kind !== 'automatic').length ?? 0;
  const full = named >= namedVersionLimit;
  const shown = useMemo(() => versions?.filter(version => !automatic || kind === 'all' || (version.kind ?? 'manual') === kind) ?? [], [automatic, kind, versions]);
  const current = shown.find(version => version.id === currentId);
  const loaded = content?.version.id === current?.id ? content : undefined;

  const choose = useCallback((id: string | undefined) => {
    setCurrentId(id);
    setSelected([]);
    setContentError('');
    setNotice('');
  }, []);

  // Supprimée ailleurs, une version emporte sa fenêtre, son menu et la sélection : aucun ne doit viser la suivante.
  const gone = Boolean(versions && currentId && !versions.some(version => version.id === currentId));
  useLayoutEffect(() => {
    if (!gone) return;
    setCurrentId(undefined);
    setSelected([]);
    setMenu(undefined);
    setContentError('');
    setOpen(window => window === 'save' ? window : undefined);
    setNotice(message => message || t('Cette version n’existe plus.'));
  }, [gone]);

  useEffect(() => {
    if (!current) return;
    const id = current.id;
    const known = cache.current.get(id);
    if (known) {
      // La dernière consultée est la dernière à quitter la mémoire.
      cache.current.delete(id);
      cache.current.set(id, known);
      setContent(known);
      return;
    }
    const controller = new AbortController();
    // Un glissement rapide sur la frise ne lit que la version où il s’arrête.
    const timer = window.setTimeout(() => {
      readVersion(request, { boardId, accountId, versionId: id }, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        cache.current.set(id, result);
        const oldest = cache.current.keys().next().value;
        if (cache.current.size > cachedVersions && oldest) cache.current.delete(oldest);
        setContent(result);
        setContentError('');
      }, error => {
        if (controller.signal.aborted) return;
        setContentError(errorText(error, momentarily));
        // Supprimée ailleurs, elle sort de la liste relue. Encore listée, la relire en boucle ne la rendrait pas.
        if (!unavailable(error) || missing.current.has(id)) return;
        missing.current.add(id);
        setReload(value => value + 1);
      });
    }, 120);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [accountId, attempt, boardId, current, request]);

  const closeWindow = () => setOpen(undefined);
  function openWindow(next: Window, trigger: HTMLElement) {
    opener.current = trigger;
    setOpen(next);
  }
  // Une fenêtre rend le focus à la commande qui l’a ouverte, ou à la frise si cette commande a disparu avec la version.
  useLayoutEffect(() => {
    if (open || !opener.current) return;
    (opener.current.isConnected ? opener.current : slider.current)?.focus({ preventScroll: true });
    opener.current = null;
  }, [open]);

  function changed(message: string, removed = false) {
    if (current) cache.current.delete(current.id);
    if (removed) choose(undefined);
    setReload(value => value + 1);
    closeWindow();
    setNotice(message);
  }

  function refused(message: string) {
    setReload(value => value + 1);
    setNotice(message);
  }

  function recover() {
    if (!loaded) return;
    try { onRecover(recoveredScene(loaded, selected)); }
    catch (error) { setNotice(errorText(error, momentarily)); }
  }

  // Pendant une lecture, l’état précédent reste en place, estompé ; après un échec, rien ne passe pour la version demandée.
  const scene = current ? content : undefined;
  const formats = useMemo(() => scene?.textFormats && new Map(scene.textFormats.map(({ objectId, format }) => [objectId, format])), [scene]);
  const surface = scene?.background ?? scene?.presentation?.background;
  const background = scene ? isBoardBackground(surface) ? surface : undefined : live.background;
  const textBackgrounds = useMemo(() => scene ? new Map((scene.textBackgrounds ?? []).map(({ objectId, color }) => [objectId, color])) : live.textBackgrounds, [scene, live.textBackgrounds]);
  const actions: BoardContextAction[] = current && menu ? [
    { label: t('Créer un tableau depuis cette version'), icon: <Plus size={16} aria-hidden="true"/>, run: () => openWindow('copy', menu) },
    { label: t('Détails et partage de la version'), icon: <History size={16} aria-hidden="true"/>, run: () => openWindow('details', menu) },
    ...(manage && current.kind !== 'automatic' ? [
      { label: t('Renommer'), icon: null, run: () => openWindow('rename', menu) },
      { label: t('Supprimer cette version'), icon: null, danger: true, run: () => openWindow('delete', menu) },
    ] : []),
  ] : [];
  const position = current ? shown.indexOf(current) : shown.length;
  const step = (offset: number) => choose(shown[position + offset]?.id);
  const look = (action: CameraCommand['action'], zoomScale?: number) =>
    setCamera(({ token }) => ({ action, token: token + 1, ...(zoomScale && { zoomScale }) }));

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (open || menu || event.target instanceof Element && event.target.closest('[role=menu]')) return;
    if (event.key === 'Escape') {
      // Le canevas retient Échap pour lui : la décision se prend ici. Un premier appui abandonne la sélection, le suivant revient au tableau.
      event.preventDefault();
      if (selected.length) setSelected([]);
      else onClose();
    } else if (loaded && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      setSelected(loaded.objects.map(({ id }) => id));
    }
  }

  return <dialog ref={root} className="version-history" aria-labelledby="version-history-title" onKeyDown={navigate} onCancel={event => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    onClose();
  }}>
    <header className="version-history-banner">
      <h2 id="version-history-title"><History size={18} aria-hidden="true"/> <span>{t('Historique des versions')}</span></h2>
      <div className="version-history-current">
        <p><strong>{current ? versionName(current) : t('Tableau actuel')}</strong>
          <span>{current ? t('{versionMoment} · Sélection seulement', { versionMoment: versionMoment(current) }) : t('Déplacez le curseur de la frise pour revoir une version.')}</span></p>
        {current && <button type="button" className="version-history-icon" aria-label={t('Actions pour la version {datedVersionName}', { datedVersionName: datedVersionName(current) })} title={t('Actions pour cette version')}
          aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={event => setMenu(menu ? undefined : event.currentTarget)}><Ellipsis size={18} aria-hidden="true"/></button>}
      </div>
      <button type="button" className="button button-primary" onClick={onClose}><ArrowLeft size={16} aria-hidden="true"/>{' '}{t('Revenir au tableau')}</button>
    </header>
    <div className="version-history-canvas" data-past={current ? '' : undefined} role="region" aria-label={t('Canevas de la version')} aria-busy={Boolean(current && !loaded && !contentError)}>
      <Canvas objects={current && contentError ? [] : scene?.objects ?? live.objects} selectedIds={selected} tool={tool} peers={peers} canEdit={false} brushPresets={defaultBrushPresets}
        onSelection={current && loaded ? setSelected : idle} onToolChange={setTool} onOperation={idle} onPresence={idle} cameraCommand={camera} onZoomChange={setZoom} showCursors={false}
        background={background} richTextFormats={scene ? formats : live.textFormats} textBackgrounds={textBackgrounds} tagColors={tagColors}/>
      {contentError ? <p className="version-history-message" role="alert">{contentError} <button type="button" className="text-button" onClick={() => {
        setContentError('');
        setAttempt(value => value + 1);
      }}>{t('Réessayer')}</button></p>
        : notice ? <p className="version-history-message" role="status">{notice}</p>
          : current && !loaded && <p className="version-history-message" role="status">{t('Chargement de la version…')}</p>}
      <NavigationBar percent={Math.round(zoom * 100)} fit={() => look('fit')} zoomIn={() => look('in')} zoomOut={() => look('out')}
        setZoom={level => level === 100 ? look('reset') : look('zoom', level / 100)}/>
    </div>
    <footer className="version-history-bar">
      {selected.length > 0 && <div className="version-history-selection" role="group" aria-label={t('Objets sélectionnés dans la version')}>
        <span role="status">{plural(selected.length, '1 objet sélectionné', '{count} objets sélectionnés', { count: selected.length })}</span>
        <button type="button" className="button button-primary" disabled={canRecover !== true} title={canRecover === true ? undefined : canRecover}
          onClick={recover}><RotateCcw size={15} aria-hidden="true"/>{' '}{t('Récupérer')}</button>
      </div>}
      <div className="version-history-commands">
        <button type="button" className="version-history-icon" aria-label={t('Version précédente')} title={t('Version précédente')} disabled={position === 0} onClick={() => step(-1)}><ChevronLeft size={20} aria-hidden="true"/></button>
        <VersionTimeline ref={slider} versions={shown} position={position} revision={live.revision} choose={choose}/>
        <button type="button" className="version-history-icon" aria-label={t('Version suivante')} title={t('Version suivante')} disabled={position >= shown.length} onClick={() => step(1)}><ChevronRight size={20} aria-hidden="true"/></button>
      </div>
      {listError ? <p className="version-history-note form-error" role="alert">{listError} <button type="button" className="text-button" onClick={() => setReload(value => value + 1)}>{t('Réessayer')}</button></p>
        : !versions ? <p className="version-history-note" role="status">{t('Chargement des versions…')}</p>
          : !versions.length ? <p className="version-history-note">{t('Aucune version pour l’instant. Le tableau en garde une d’elle-même après une heure de travail.')}</p>
            : full && <p className="version-history-note" id="version-history-full">{t('{namedVersionLimit} versions nommées sur {namedVersionLimit}.', { namedVersionLimit })}{' '}{manage
              ? t('Supprimez-en une pour en enregistrer une autre.') : t('Le tableau n’en garde pas plus.')}</p>}
      <div className="version-history-tools">
        {automatic && <label>{t('Afficher')}<select value={kind} onChange={event => { setKind(event.currentTarget.value as Kind); choose(undefined); }}>
          <option value="all">{t('Toutes les versions')}</option><option value="manual">{t('Versions nommées')}</option><option value="automatic">{t('Versions automatiques')}</option>
        </select></label>}
        <button type="button" className="button button-secondary" disabled={!versions || full} aria-describedby={full ? 'version-history-full' : undefined}
          onClick={event => openWindow('save', event.currentTarget)}><Plus size={16} aria-hidden="true"/>{' '}{t('Enregistrer une version')}</button>
      </div>
    </footer>
    {menu && current && <BoardContextMenu anchor={menu} align="end" downward label={t('Actions pour la version {datedVersionName}', { datedVersionName: datedVersionName(current) })} actions={actions}
      close={restore => { if (restore) menu.focus(); setMenu(undefined); }}/>}
    {open === 'save' && renderSave(closeWindow, () => changed(t('Version enregistrée.')))}
    {current && open === 'copy' && renderCopy(current, closeWindow)}
    {current && open === 'details' && renderDetails(current, closeWindow, () => setOpen('copy'))}
    {current && open === 'rename' && <RenameVersionDialog boardId={boardId} accountId={accountId} version={current} request={request} close={closeWindow} refused={refused}
      renamed={() => changed(t('Version renommée.'))}/>}
    {current && open === 'delete' && <DeleteVersionDialog boardId={boardId} accountId={accountId} version={current} request={request} close={closeWindow} refused={refused}
      removed={() => changed(t('Version supprimée.'), true)}/>}
  </dialog>;
}
