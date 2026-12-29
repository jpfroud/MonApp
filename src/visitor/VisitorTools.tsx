import type { Landing } from '../use-unaimed-landing';
import { Camera, Hand, Image as ImageIcon, MessageCirclePlus, MousePointer2, Network, Palette, PencilLine, Shapes, Smile, StickyNote, Table2, Type, Upload } from 'lucide-react';
import { useState, type ReactNode, type RefObject } from 'react';
import BoardToolbar, { type BoardTool } from '../board-shell/BoardToolbar';
import { emojiImage, emojiWaits } from '../emoji/emoji-image';
import IconsPanel, { type PictogramChoice } from '../board-shell/IconsPanel';
import PhotoMenu, { photoAnchor } from '../board-shell/PhotoMenu';
import { canvasSize, fitToView, type PhoneView } from '../view-fit';
import ImagesPanel, { type ImagePanelChoice } from '../board-shell/ImagesPanel';
import ActionsPanel, { type PanelAction } from '../board-shell/PanelActions';
import { firstIconDrag, toolDrag, type LastChoices, type ToolDrag } from '../board-shell/quick-place';
import ShapesPanel, { isConnectorChoice, type ConnectorChoice, type ShapePanelChoice } from '../board-shell/ShapesPanel';
import TablesPanel, { type TablesPanelChoice } from '../board-shell/TablesPanel';
import { newLineInk } from '../board-ink';
import { memberShapeStyle } from '../canvas-object-style';
import { createMindMapRoot } from '../mind-map';
import { shapeCreation } from '../figure-shapes';
import { shapeSections } from '../shape-options';
import { defaultStickyColor, defaultStickyDimensions } from '../sticky-appearance';
import type { BoardObject, CanvasPlacementSurface, Point, Tool } from '../model';
import type { PlaceChoice, PlacementPointer } from '../use-placement-drag';
import type { VisitorEditing } from './use-visitor-edits';
import { t } from '../i18n/text.ts';

export type VisitorPanel = 'sticky' | 'text' | 'shapes' | 'icons' | 'images' | 'tables' | 'import' | 'more';

/** Barre d’outils et panneaux des membres, sans l’animation, les composants réservés aux membres ni les imports qu’ils ouvrent. */
export default function VisitorTools({ module, editing, enabled, tool, connector, panel, compact, focused, objects, surface, placement, bar, host, connectionPoints, comment,
  chooseTool, toggle, show, close, dismiss, arm, last, remember, stickySize, report, create, pickImage, dropImages, center, landing, view }: {
  module: typeof import('../Canvas');
  editing: VisitorEditing;
  /** Faux pendant une coupure ou un tour privé : les outils restent en place, sans agir. */
  enabled: boolean;
  tool: Tool;
  connector: ConnectorChoice;
  panel: VisitorPanel | null;
  compact: boolean;
  focused: boolean;
  objects: BoardObject[];
  surface: HTMLElement | null;
  placement: RefObject<CanvasPlacementSurface | null>;
  bar: RefObject<HTMLDivElement | null>;
  host: RefObject<HTMLDivElement | null>;
  connectionPoints: { enabled: boolean; change: (enabled: boolean) => void };
  /** Commenter un post-it. Absent si ce lien ne le permet pas. */
  comment?: { active: boolean; run: () => void };
  chooseTool: (tool: Tool) => void;
  toggle: (panel: VisitorPanel, trigger: HTMLButtonElement, keyboard: boolean) => void;
  show: (panel: VisitorPanel) => void;
  /** Referme et rend le focus au bouton ; `dismiss` referme sans déplacer le focus. */
  close: () => void;
  dismiss: () => void;
  arm: (choice: ConnectorChoice) => void;
  /** Dernier choix fait avec chaque outil : le glisser depuis la barre le pose de nouveau. */
  last: LastChoices;
  remember: (choice: LastChoices) => void;
  stickySize: () => Pick<BoardObject, 'w' | 'h'> | undefined;
  report: (message: string) => void;
  create: (object: BoardObject, then?: 'type') => boolean;
  pickImage: (camera?: boolean) => void;
  dropImages: (files: readonly File[]) => void;
  center: () => Point;
  landing: Landing;
  view: () => PhoneView | undefined;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [photoMenu, setPhotoMenu] = useState<HTMLButtonElement>();
  const [lastPen, setLastPen] = useState<'pen' | 'highlight' | 'eraser'>('pen');
  const drawingTool = tool === 'pen' || tool === 'highlight' || tool === 'eraser';
  if (drawingTool && tool !== lastPen) setLastPen(tool);
  const { tools } = editing;
  const [mindMapArmed, setMindMapArmed] = useState(false);
  if (mindMapArmed && (tool !== 'select' || panel || compact || !enabled || !tools?.mindMaps)) setMindMapArmed(false);
  const shapeTool = tool === 'rect' || tool === 'ellipse' || tool === 'connector' || tool === 'line' || tool === 'arrow';
  const panelTool = (id: VisitorPanel, label: string, icon: ReactNode, extra?: Partial<BoardTool>): BoardTool => ({ id, label, icon,
    expanded: panel === id, disabled: !enabled, run: (trigger, keyboard) => toggle(id, trigger, keyboard), drag: drags[id], ...extra });
  const navigation: BoardTool[] = [
    { id: 'select', label: t('Sélection'), shortcut: 'V', icon: <MousePointer2 size={20}/>, active: tool === 'select' && !panel, run: () => chooseTool('select') },
    { id: 'hand', label: t('Déplacer la vue'), shortcut: 'H', icon: <Hand size={20}/>, active: tool === 'hand', run: () => chooseTool('hand') },
  ];
  const stickyChoice = () => last.sticky ?? { color: defaultStickyColor, ...(stickySize() ?? defaultStickyDimensions) };
  const addMindMap = (point: Point) => {
    const { made, show } = landing.land(point, at => createMindMapRoot(crypto.randomUUID(), at), node => [node]);
    if (!create(made, 'type')) return false;
    show();
    dismiss();
    return true;
  };
  /** Barre du bas : toucher « Post-it » écrit la note tout de suite. Couleurs et formats s’ouvrent d’un appui long ou depuis « Plus d’outils ». */
  const stickyTool = () => panelTool('sticky', t('Post-it'), <StickyNote size={20}/>, { shortcut: 'N', ...(compact && {
    expanded: panel === 'sticky' || undefined,
    hold: trigger => toggle('sticky', trigger, false),
    run: () => {
      if (panel === 'sticky') { close(); return; }
      chooseTool('select');
      placement.current?.writeSticky(stickyChoice());
    },
  }) });
  const drawTools = (): BoardTool[] => tools?.drawing ? [{ id: 'draw', label: t('Dessiner'), shortcut: 'D', icon: <PencilLine size={20}/>, active: drawingTool || undefined,
    disabled: !enabled, run: () => chooseTool(lastPen) }] : [];
  const photoTools = (): BoardTool[] => tools?.images ? [{ id: 'photo', label: t('Photo'), icon: <Camera size={20}/>, disabled: !enabled, expanded: Boolean(photoMenu),
    run: trigger => { dismiss(); setPhotoMenu(photoMenu ? undefined : photoAnchor(trigger, bar.current)); } }] : [];

  function finish(object: BoardObject, then?: 'type') {
    if (!create(object, then)) return false;
    dismiss();
    return true;
  }
  const placeShape: PlaceChoice<ShapePanelChoice> = (choice, position, commit) => {
    if (commit) remember({ shapes: choice });
    if (isConnectorChoice(choice)) {
      if (!position) return void arm(choice);
      return placement.current?.place({ w: 162, h: 0, refusal: t('Déposez le connecteur à l’intérieur du canevas.'),
        create: origin => finish({ id: crypto.randomUUID(), type: 'connector', ...origin, w: 162, h: 0, color: newLineInk, ...choice.style }) }, position, commit);
    }
    const { shape, w, h } = choice;
    return placement.current?.place({ w, h, refusal: t('Déposez la forme à l’intérieur du canevas.'),
      create: origin => finish({ id: crypto.randomUUID(), type: shape === 'ellipse' ? 'ellipse' : 'rect', ...origin, w, h, ...memberShapeStyle, ...shapeCreation(shape) }) }, position, commit);
  };
  function placePicture({ url, label, w, h }: { url: string; label: string; w: number; h: number }, bare: boolean, refusal: string,
    position: PlacementPointer | undefined, commit: boolean) {
    return placement.current?.place({ w, h, refusal, create: origin => finish({ id: crypto.randomUUID(), type: 'image', ...origin, w, h, url, imageAlt: label,
      ...(bare && { fill: '#00000000', strokeWidth: 0 }) }) }, position, commit);
  }
  const placeIcon: PlaceChoice<PictogramChoice> = (choice, position, commit) => {
    if (commit) remember({ icons: choice });
    return placePicture({ ...choice, w: 72, h: 72 }, true, t('Déposez le pictogramme à l’intérieur du canevas.'), position, commit);
  };
  const placeImage: PlaceChoice<ImagePanelChoice> = (choice, position, commit) => {
    if (commit) remember({ images: choice });
    const at = position && { clientX: position.clientX, clientY: position.clientY };
    if (commit && choice.kind === 'emoji' && emojiWaits(choice.emoji, () => { placeImage(choice, at, true); })) return;
    // Un emoji n’est dessiné qu’au moment de le poser.
    const url = choice.kind === 'image' ? choice.url : commit ? emojiImage(choice.emoji) : '';
    if (url !== undefined) return placePicture({ ...choice, url }, choice.kind === 'emoji', t('Déposez l’image à l’intérieur du canevas.'), position, commit);
  };
  const placeTable: PlaceChoice<TablesPanelChoice> = (kind, position, commit) => {
    if (commit) remember({ tables: kind });
    const size = fitToView(module.panelObjectSize(kind === 'table' ? 'table' : 'frame'), view(),
      kind === 'table' ? undefined : canvasSize(editing.canvasBounds));
    if (kind === 'table') return placement.current?.place({ ...size, refusal: t('Déposez le tableau à l’intérieur du canevas.'),
      create: origin => finish({ ...module.createPanelObject('table', origin), ...size }, 'type') }, position, commit);
    return placement.current?.place({ ...size, contained: true, gathers: true, refusal: t('Déposez toute la zone à l’intérieur du canevas.'),
      create: origin => finish({ ...module.createCanvasObjectAt(origin, 'frame'), ...size }, 'type') }, position, commit);
  };

  /** Glisser un outil de la barre pose le dernier objet choisi avec lui, ou son premier choix. */
  const drags: Partial<Record<string, () => ToolDrag>> = {
    sticky: () => toolDrag('sticky', stickyChoice(), (...target) => placement.current?.placeSticky(...target)),
    text: () => toolDrag('text', last.text ?? 'paragraph', (...target) => placement.current?.placeText(...target)),
    shapes: () => toolDrag('shapes', last.shapes ?? shapeSections[0].choices[0], placeShape),
    icons: () => last.icons ? toolDrag('icons', last.icons, placeIcon) : firstIconDrag(placeIcon, () => report(t('Catalogue indisponible. Rouvrez les icônes.'))),
    // Sans image déjà posée, il n’y a rien à glisser : le panneau s’ouvre pour en choisir une.
    images: () => last.images ? toolDrag('images', last.images, placeImage)
      : { place: (_position, commit) => { if (commit) show('images'); return undefined; }, silhouette: () => ({}) },
    tables: () => toolDrag('tables', last.tables ?? 'table', placeTable),
    'mind-map': () => toolDrag('mind-map', createMindMapRoot('', { x: 0, y: 0 }), ({ w, h }, position, commit) => placement.current?.place({ w, h,
      refusal: t('Déposez la carte mentale à l’intérieur du canevas.'), create: ({ x, y }) => addMindMap({ x: x + w / 2, y: y + h / 2 }) }, position, commit)),
  };
  const creation: BoardTool[] = tools ? [
    ...(tools.sticky ? [stickyTool()] : []),
    ...(compact ? [...drawTools(), ...photoTools()] : []),
    ...(tools.text ? [panelTool('text', t('Texte'), <Type size={20}/>, { shortcut: 'T' })] : []),
    ...(comment ? [{ id: 'comment', label: t('Commentaire'), shortcut: 'C', icon: <MessageCirclePlus size={20}/>, disabled: !enabled, active: comment.active || undefined, run: comment.run }] : []),
    ...(tools.shapes ? [panelTool('shapes', t('Formes et connecteurs'), <Shapes size={20}/>, { active: shapeTool && !panel || undefined })] : []),
    ...(tools.icons ? [panelTool('icons', t('Icônes'), <Smile size={20}/>)] : []),
    ...(tools.images ? [panelTool('images', t('Images'), <ImageIcon size={20}/>)] : []),
    ...(tools.mindMaps ? [{ id: 'mind-map', label: t('Carte mentale'), icon: <Network size={20}/>, disabled: !enabled, drag: drags['mind-map'],
      active: mindMapArmed || undefined, disarm: mindMapArmed ? () => setMindMapArmed(false) : undefined, run: (_trigger: HTMLButtonElement, keyboard: boolean) => {
        if (keyboard || compact) { addMindMap(center()); return; }
        if (!mindMapArmed) chooseTool('select');
        setMindMapArmed(!mindMapArmed);
      } }] : []),
    ...(tools.tables ? [panelTool('tables', t('Tableaux et zones'), <Table2 size={20}/>, { active: tool === 'frame' && !panel || undefined })] : []),
    ...(compact ? [] : drawTools()),
    ...(tools.import && tools.images ? [panelTool('import', t('Importer'), <Upload size={20}/>)] : []),
  ] : [];
  const overflowed: PanelAction[] = [
    ...(compact && tools?.sticky ? [{ id: 'sticky-panel', label: t('Post-it : couleurs et formats'), icon: <Palette size={18}/>, disabled: !enabled, run: (button: HTMLButtonElement) => toggle('sticky', button, true) }] : []),
    ...creation.filter(({ id }) => hidden.includes(id)).map(({ id, label, icon, disabled, run }) => ({ id, label, icon, disabled, run: (button: HTMLButtonElement) => run(button, true) })),
  ];

  return <div className="board-tools">
    <BoardToolbar ref={bar} surface={surface} horizontal={compact} focused={focused} navigation={navigation} tools={creation}
      more={{ expanded: panel === 'more', extras: compact && Boolean(tools?.sticky), close: dismiss, toggle: (trigger, keyboard) => toggle('more', trigger, keyboard), onOverflow: setHidden }}/>
    <div className="tool-panel-host" ref={host}>
      {photoMenu && compact && <PhotoMenu anchor={photoMenu} pick={pickImage} close={restoreFocus => {
        setPhotoMenu(undefined);
        if (restoreFocus) photoMenu.focus({ preventScroll: true });
      }}/>}
      {panel === 'shapes' && <ShapesPanel figures={editing.looks} place={placeShape} placeIcon={placeIcon} surface={surface} active={tool === 'connector' ? connector.id : undefined} close={close} connectionPoints={connectionPoints}/>}
      {panel === 'icons' && <IconsPanel place={placeIcon} surface={surface} close={close}/>}
      {panel === 'images' && <ImagesPanel objects={objects} choose={() => { dismiss(); pickImage(); }} take={() => { dismiss(); pickImage(true); }} drop={files => { dismiss(); dropImages(files); }}
        place={placeImage} surface={surface} close={close}/>}
      {panel === 'tables' && <TablesPanel available={kind => kind !== 'grid' && kind !== 'planner' && kind !== 'dynamic'} place={placeTable} surface={surface} close={close}/>}
      {panel === 'import' && <ActionsPanel id="import-panel" title={t('Importer')} hint={t('Récupérez vos fichiers sur le tableau.')} close={close} groups={[{ actions: [
        { id: 'image', label: t('Image'), hint: t('PNG, JPEG, GIF, WebP ou AVIF'), icon: <ImageIcon size={18}/>, run: () => { dismiss(); pickImage(); } }] }]}/>}
      {panel === 'more' && <ActionsPanel id="more-tools-panel" title={t('Plus d’outils')} close={close} groups={[{ actions: overflowed }]}/>}
    </div>
  </div>;
}
