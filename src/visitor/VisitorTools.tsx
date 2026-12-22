import { Hand, Image as ImageIcon, MousePointer2, Network, PencilLine, Shapes, Smile, StickyNote, Table2, Type, Upload } from 'lucide-react';
import { useState, type ReactNode, type RefObject } from 'react';
import BoardToolbar, { type BoardTool } from '../board-shell/BoardToolbar';
import { emojiImage } from '../board-shell/emojis';
import IconsPanel, { type PictogramChoice } from '../board-shell/IconsPanel';
import ImagesPanel, { type ImagePanelChoice } from '../board-shell/ImagesPanel';
import ActionsPanel from '../board-shell/PanelActions';
import ShapesPanel, { isConnectorChoice, type ConnectorChoice, type ShapePanelChoice } from '../board-shell/ShapesPanel';
import TablesPanel, { type TablesPanelChoice } from '../board-shell/TablesPanel';
import { creationInk, memberShapeStyle } from '../canvas-object-style';
import { createMindMapRoot } from '../mind-map';
import type { BoardObject, CanvasPlacementSurface, Point, Tool } from '../model';
import type { PlaceChoice, PlacementPointer } from '../use-placement-drag';
import type { VisitorEditing } from './use-visitor-edits';

export type VisitorPanel = 'sticky' | 'text' | 'shapes' | 'icons' | 'images' | 'tables' | 'import' | 'more';

/** Barre d’outils et panneaux des membres, sans l’animation, les composants réservés aux membres ni les imports qu’ils ouvrent. */
export default function VisitorTools({ module, editing, enabled, tool, connector, panel, compact, objects, surface, placement, bar, host, connectionPoints,
  chooseTool, toggle, close, dismiss, arm, create, pickImage, dropImages, center }: {
  module: typeof import('../Canvas');
  editing: VisitorEditing;
  /** Faux pendant une coupure ou un tour privé : les outils restent en place, sans agir. */
  enabled: boolean;
  tool: Tool;
  connector: ConnectorChoice;
  panel: VisitorPanel | null;
  compact: boolean;
  objects: BoardObject[];
  surface: HTMLElement | null;
  placement: RefObject<CanvasPlacementSurface | null>;
  bar: RefObject<HTMLDivElement | null>;
  host: RefObject<HTMLDivElement | null>;
  connectionPoints: { enabled: boolean; change: (enabled: boolean) => void };
  chooseTool: (tool: Tool) => void;
  toggle: (panel: VisitorPanel, trigger: HTMLButtonElement, keyboard: boolean) => void;
  /** Referme et rend le focus au bouton ; `dismiss` referme sans déplacer le focus. */
  close: () => void;
  dismiss: () => void;
  arm: (choice: ConnectorChoice) => void;
  create: (object: BoardObject, then?: 'type') => boolean;
  pickImage: () => void;
  dropImages: (files: readonly File[]) => void;
  center: () => Point;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [lastPen, setLastPen] = useState<'pen' | 'highlight' | 'eraser'>('pen');
  const drawingTool = tool === 'pen' || tool === 'highlight' || tool === 'eraser';
  if (drawingTool && tool !== lastPen) setLastPen(tool);
  const { tools } = editing;
  const shapeTool = tool === 'rect' || tool === 'ellipse' || tool === 'connector' || tool === 'line' || tool === 'arrow';
  const panelTool = (id: VisitorPanel, label: string, icon: ReactNode, extra?: Partial<BoardTool>): BoardTool => ({ id, label, icon,
    expanded: panel === id, disabled: !enabled, run: (trigger, keyboard) => toggle(id, trigger, keyboard), ...extra });
  const navigation: BoardTool[] = [
    { id: 'select', label: 'Sélection', shortcut: 'V', icon: <MousePointer2 size={20}/>, active: tool === 'select' && !panel, run: () => chooseTool('select') },
    { id: 'hand', label: 'Déplacer la vue', shortcut: 'H', icon: <Hand size={20}/>, active: tool === 'hand', run: () => chooseTool('hand') },
  ];
  const creation: BoardTool[] = tools ? [
    panelTool('sticky', 'Post-it', <StickyNote size={20}/>, { shortcut: 'N' }),
    panelTool('text', 'Texte', <Type size={20}/>, { shortcut: 'T' }),
    ...(tools.shapes ? [panelTool('shapes', 'Formes et connecteurs', <Shapes size={20}/>, { active: shapeTool && !panel || undefined })] : []),
    ...(tools.images ? [panelTool('icons', 'Icônes', <Smile size={20}/>), panelTool('images', 'Images', <ImageIcon size={20}/>)] : []),
    ...(tools.shapes ? [{ id: 'mind-map', label: 'Carte mentale', icon: <Network size={20}/>, disabled: !enabled, run: () => {
      dismiss();
      create(createMindMapRoot(crypto.randomUUID(), center()), 'type');
    } }] : []),
    panelTool('tables', 'Tableaux et zones', <Table2 size={20}/>, { active: tool === 'frame' && !panel || undefined }),
    ...(tools.drawing ? [{ id: 'draw', label: 'Dessiner', shortcut: 'P', icon: <PencilLine size={20}/>, active: drawingTool || undefined,
      disabled: !enabled, run: () => chooseTool(lastPen) }] : []),
    ...(tools.images ? [panelTool('import', 'Importer', <Upload size={20}/>)] : []),
  ] : [];

  function finish(object: BoardObject) {
    if (!create(object)) return false;
    dismiss();
    return true;
  }
  const placeShape: PlaceChoice<ShapePanelChoice> = (choice, position, commit) => {
    if (isConnectorChoice(choice)) {
      if (!position) return void arm(choice);
      return placement.current?.place({ w: 162, h: 0, refusal: 'Déposez le connecteur à l’intérieur du canevas.',
        create: origin => finish({ id: crypto.randomUUID(), type: 'connector', ...origin, w: 162, h: 0, color: creationInk, ...choice.style }) }, position, commit);
    }
    const { shape, w, h } = choice;
    return placement.current?.place({ w, h, refusal: 'Déposez la forme à l’intérieur du canevas.',
      create: origin => finish({ id: crypto.randomUUID(), type: shape === 'ellipse' ? 'ellipse' : 'rect', ...origin, w, h, shape, ...memberShapeStyle }) }, position, commit);
  };
  function placePicture({ url, label, w, h }: { url: string; label: string; w: number; h: number }, bare: boolean, refusal: string,
    position: PlacementPointer | undefined, commit: boolean) {
    return placement.current?.place({ w, h, refusal, create: origin => finish({ id: crypto.randomUUID(), type: 'image', ...origin, w, h, url, imageAlt: label,
      ...(bare && { fill: '#00000000', strokeWidth: 0 }) }) }, position, commit);
  }
  const placeIcon: PlaceChoice<PictogramChoice> = (choice, position, commit) =>
    placePicture({ ...choice, w: 72, h: 72 }, true, 'Déposez le pictogramme à l’intérieur du canevas.', position, commit);
  const placeImage: PlaceChoice<ImagePanelChoice> = (choice, position, commit) => {
    // Un emoji n’est dessiné qu’au moment de le poser.
    const url = choice.kind === 'image' ? choice.url : commit ? emojiImage(choice.emoji) : '';
    if (url !== undefined) return placePicture({ ...choice, url }, choice.kind === 'emoji', 'Déposez l’image à l’intérieur du canevas.', position, commit);
  };
  const placeTable: PlaceChoice<TablesPanelChoice> = (kind, position, commit) => {
    if (kind === 'table') return placement.current?.place({ ...module.panelObjectSize('table'), refusal: 'Déposez le tableau à l’intérieur du canevas.',
      create: origin => finish(module.createPanelObject('table', origin)) }, position, commit);
    return placement.current?.place({ ...module.panelObjectSize('frame'), contained: true, refusal: 'Déposez toute la zone à l’intérieur du canevas.',
      create: origin => finish(module.createCanvasObjectAt(origin, 'frame')) }, position, commit);
  };

  return <div className="board-tools">
    <BoardToolbar ref={bar} horizontal={compact} navigation={navigation} tools={creation}
      more={{ expanded: panel === 'more', toggle: (trigger, keyboard) => toggle('more', trigger, keyboard), onOverflow: setHidden }}/>
    <div className="tool-panel-host" ref={host}>
      {panel === 'shapes' && <ShapesPanel place={placeShape} surface={surface} active={tool === 'connector' ? connector.id : undefined} close={close} connectionPoints={connectionPoints}/>}
      {panel === 'icons' && <IconsPanel place={placeIcon} surface={surface} close={close}/>}
      {panel === 'images' && <ImagesPanel objects={objects} choose={() => { dismiss(); pickImage(); }} drop={files => { dismiss(); dropImages(files); }}
        place={placeImage} surface={surface} close={close}/>}
      {panel === 'tables' && <TablesPanel available={kind => kind !== 'grid'} place={placeTable} surface={surface} close={close}/>}
      {panel === 'import' && <ActionsPanel id="import-panel" title="Importer" hint="Récupérez vos fichiers sur le tableau." close={close} groups={[{ actions: [
        { id: 'image', label: 'Image', hint: 'PNG, JPEG, GIF, WebP ou AVIF', icon: <ImageIcon size={18}/>, run: () => { dismiss(); pickImage(); } }] }]}/>}
      {panel === 'more' && <ActionsPanel id="more-tools-panel" title="Plus d’outils" close={close} groups={[{ actions: creation.filter(({ id }) => hidden.includes(id))
        .map(({ id, label, icon, disabled, run }) => ({ id, label, icon, disabled, run: button => run(button, true) })) }]}/>}
    </div>
  </div>;
}
