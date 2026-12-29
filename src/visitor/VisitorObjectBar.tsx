import { Captions, CaptionsOff, Eye, GitBranchPlus, ListPlus, Square, Tag, TextCursorInput } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { arrange, arrangementUnitCount, type Arrangement } from '../arrange';
import { boardBackgrounds, type BoardBackground } from '../board-background';
import { normalizeBoardRichTextLines } from '../board-rich-text-layout';
import { isBpmnShape } from '../bpmn-shape';
import { takesAutomaticSize } from '../shape-text-size.ts';
import { canonicalFillColor, hasAutomaticInk, labelInkAppearance, objectBodyFill, paintedAreas, paperUnder, textStyle } from '../canvas-object-style';
import { connectionLabelStyle, isConnectionLine } from '../connection-line';
import { hasImageCaption, imageCaptionHidden, imageCaptionPatch } from '../image-caption';
import { isMindMapNode } from '../mind-map';
import { shapeFields, shownShape } from '../figure-shapes';
import type { BoardObject, DrawnShape } from '../model';
import AreaControls from '../object-bar/AreaControls';
import ColorControl from '../object-bar/ColorControl';
import ConnectorControls from '../object-bar/ConnectorControls';
import FontSizeControl, { steppedFontSize } from '../object-bar/FontSizeControl';
import ImageCaption from '../object-bar/ImageCaption';
import { labelStylePatch, labelTextTarget } from '../object-bar/label-target';
import { WidthControl } from '../object-bar/LineControls';
import ObjectBar, { BarAction, BarGroup, BarPanel, MoveHandle, type BarChoice } from '../object-bar/ObjectBar';
import { ArrangeControl, FilterControl, ResizeControl, ShapeControl, TypeControl, noteIcon } from '../object-bar/SelectionControls';
import TableControls from '../object-bar/TableControls';
import TagPicker from '../object-bar/TagPicker';
import { styledTextTarget, type TextTarget } from '../object-bar/text-target';
import TableTextControls from '../object-bar/TableTextControls';
import { AlignControl, TextControls } from '../object-bar/TextControls';
import { stickyBorderEnabled, stickyFormat, stickyFormatPatch, stickySize, stickySizeOptions } from '../sticky-appearance';
import type { BoardTag } from '../board-tags';
import { stickyTagKey, stickyTagLimit } from '../sticky-tags';
import type { TableContentChange } from '../table-structure';
import { layoutTable, tableRange } from '../table-style';
import { visitorEditLimit, type VisitorPatch } from './edits';
import type { VisitorEditing } from './use-visitor-edits';
import type { VisitorGestures } from './use-visitor-gestures';
import { t } from '../i18n/text.ts';

const alignments: ReadonlyArray<[Arrangement, string, string]> = [
  ['left', t('Aligner à gauche'), t('Horizontal')], ['center', t('Aligner au centre'), t('Horizontal')],
  ['right', t('Aligner à droite'), t('Horizontal')], ['spread-x', t('Espacer horizontalement'), t('Horizontal')],
  ['top', t('Aligner en haut'), t('Vertical')], ['middle', t('Aligner au milieu'), t('Vertical')],
  ['bottom', t('Aligner en bas'), t('Vertical')], ['spread-y', t('Espacer verticalement'), t('Vertical')],
];
const packings: ReadonlyArray<[Arrangement, string]> = [['pack-row', t('Ranger en rangée')], ['pack-column', t('Ranger en colonne')],
  ['pack-grid', t('Ranger en grille')], ['pack-type', t('Ranger par type')]];
const defaultLine = '#8065e9';

const isShape = (object: BoardObject) => object.type === 'rect' || object.type === 'ellipse';
const shapeOf = (object: BoardObject): DrawnShape => shownShape(object) ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
const lineInk = (object: BoardObject) => canonicalFillColor(object.stroke ?? object.color ?? defaultLine);
const sameFormat = (a: BoardLabelTextFormat | null, b: BoardLabelTextFormat | null) => JSON.stringify(a) === JSON.stringify(b);

/** La barre d’objet des membres, réduite à ce que le serveur accepte d’un invité. */
export default function VisitorObjectBar({ selection, objects, editing, gestures, background, tags, noteSize, focusCanvas, select, editConnectionLabel, move, more, report }: {
  selection: readonly BoardObject[];
  objects: BoardObject[];
  editing: VisitorEditing;
  gestures: VisitorGestures;
  background: BoardBackground;
  /** Étiquettes en couleur du tableau : elles se posent et se retirent, leur liste appartient aux membres. */
  tags: readonly BoardTag[];
  /** Corps réellement dessiné quand la taille du post-it est automatique. */
  noteSize: (note: BoardObject, format: BoardLabelTextFormat | undefined) => number;
  focusCanvas: () => void;
  select: (ids: string[]) => void;
  editConnectionLabel: (line: BoardObject) => void;
  move: { object: BoardObject; run: () => void } | undefined;
  more?: ReactNode;
  report: (message: string) => void;
}) {
  const object = selection[0];
  const editsOf = (patchOf: (object: BoardObject) => VisitorPatch | undefined, targets: readonly BoardObject[]) => targets.flatMap(target => {
    const patch = patchOf(target);
    return patch && Object.keys(patch).length ? [{ id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch }] : [];
  });
  const change = (patchOf: (object: BoardObject) => VisitorPatch | undefined, targets = selection) => {
    const edits = editsOf(patchOf, targets);
    const { w, h } = targets.length === 1 && targets[0].type === 'sticky' && edits[0]?.patch || {};
    return gestures.submit(edits, w !== undefined && h !== undefined ? { accept: () => gestures.rememberSize({ w, h }) } : undefined);
  };
  /** La liste se recalcule sur la version du serveur : une étiquette posée au même moment par quelqu’un d’autre reste. */
  const changeTags = (tagsOf: (note: BoardObject) => string[] | undefined) => {
    for (let index = 0; index < selection.length; index += visitorEditLimit) {
      const ids = new Set(selection.slice(index, index + visitorEditLimit).map(({ id }) => id));
      const edits = (current: readonly BoardObject[]) => editsOf(note => {
        const next = tagsOf(note);
        return next && { tags: next };
      }, current.filter(({ id }) => ids.has(id)));
      editing.submit(edits(selection), { rebase: edits });
    }
  };
  const update = (patch: VisitorPatch) => change(() => patch);
  const areas = useMemo(() => paintedAreas(objects.values()), [objects]);
  const ink = (target: BoardObject) => labelInkAppearance(target, paperUnder(target, areas, boardBackgrounds[background]));

  function label(target: BoardObject): TextTarget {
    if (target.type !== 'sticky' && target.type !== 'text' && !isShape(target)) return styledTextTarget({ bold: target.fontWeight === 'bold',
      italic: target.fontStyle === 'italic', color: target.textColor ?? '', apply: patch => update(labelStylePatch(patch)) });
    const text = target.text ?? '';
    const format = editing.formats.get(target.id) ?? null;
    return labelTextTarget({ object: target, ink: ink(target), text: normalizeBoardRichTextLines(text), format, lists: true, links: false,
      unavailable: false, report, edit: async compute => {
        const next = compute(normalizeBoardRichTextLines(text), format);
        if (next === undefined) return false;
        return sameFormat(format, next) || await editing.submitRichText(target.id, text, format, text, next) === true;
      } }, update);
  }

  // Bordure, étiquettes et format d’un post-it existant : le serveur ne les ouvre qu’avec son option.
  const noteFormats = (): BarChoice[] => ([['square', t('Post-it carré'), 1, 1], ['rectangle', t('Post-it rectangulaire'), 5, 3], ['round', t('Post-it rond'), 1, 1]] as const)
    .map(([format, name, w, h]) => {
      const checked = selection.every(note => stickyFormat(note) === format);
      return { label: name, group: t('Post-it'), checked, icon: noteIcon(format === 'round' ? 'ellipse' : 'rectangle', w, h),
        run: () => change(note => stickyFormat(note) === format ? undefined : stickyFormatPatch(note, format)) };
    });
  function noteTags(label: string) {
    const tagged = (target: BoardObject, key: string) => target.tags?.some(tag => stickyTagKey(tag) === key);
    return <BarPanel id="tags" label={label} icon={<Tag size={17} aria-hidden="true"/>} endsText
      className={selection.some(note => note.tags?.length) ? 'object-bar__button--set' : ''} panelClass="tag-panel">
      <TagPicker notes={selection} tags={tags} objects={objects} limit={stickyTagLimit} pending={false} dropped={[]} sent={false} open={() => {}}
        apply={({ label }, remove) => {
          const key = stickyTagKey(label);
          changeTags(note => Boolean(tagged(note, key)) !== remove ? undefined
            : [...(note.tags ?? []).filter(tag => stickyTagKey(tag) !== key), ...(remove ? [] : [label])]);
        }}/>
    </BarPanel>;
  }

  function noteControls(note: BoardObject) {
    const border = stickyBorderEnabled(note);
    return <>
      <TextControls objectId={note.id} whole={label(note)}
        size={<FontSizeControl label={t('Taille du texte du post-it')} auto value={note.fontSize} shown={note.fontSize ?? noteSize(note, editing.formats.get(note.id))}
          change={fontSize => update({ fontSize } as VisitorPatch)}/>}
        align={<AlignControl value={note.textAlign ?? 'center'} change={textAlign => update({ textAlign })}/>}/>
      <BarGroup>
        {editing.appearance && <BarAction label={t('Bordure du post-it')} icon={<Square size={17} strokeWidth={3} aria-hidden="true"/>} pressed={border}
          run={() => update({ strokeWidth: border ? 0 : 2 })}/>}
        <ColorControl id="fill" label={t('Couleur du post-it')} kind="fill" opacity value={canonicalFillColor(objectBodyFill(note))} choose={fill => update({ fill })}/>
      </BarGroup>
      {editing.appearance && <BarGroup>{noteTags(t('Étiquettes du post-it'))}</BarGroup>}
      <BarGroup>
        {editing.appearance && <TypeControl choices={noteFormats()}/>}
        <ResizeControl choices={stickySizeOptions.map(([size, name]) => {
          const { w, h } = stickySize(stickyFormat(note), size);
          const checked = note.w === w && note.h === h;
          return { label: name, checked, run: () => { if (!checked) update({ w, h }); } };
        })}/>
      </BarGroup>
    </>;
  }

  const labelControls = (target: BoardObject) => <TextControls objectId={target.id} whole={label(target)} ink={canonicalFillColor(ink(target).foreground)}
    size={<FontSizeControl label={t('Taille du texte')} auto={takesAutomaticSize(target)} value={takesAutomaticSize(target) ? target.fontSize : textStyle(target).fontSize} shown={textStyle(target).fontSize}
      change={fontSize => { if (fontSize !== null || takesAutomaticSize(target)) update({ fontSize } as VisitorPatch); }}/>}
    align={<AlignControl value={textStyle(target, isBpmnShape(target.shape)).textAlign} change={textAlign => update({ textAlign })}/>}/>;

  const shapeControls = (target: BoardObject) => <>
    {isMindMapNode(target) && editing.tools?.mindMaps && <BarGroup>
      <BarAction label={t('Ajouter un nœud enfant')} icon={<GitBranchPlus size={17} aria-hidden="true"/>} endsText run={() => gestures.growMindMap(target.id, 'child')}/>
      {target.mindMapParentId !== null && <BarAction label={t('Ajouter un nœud voisin')} icon={<ListPlus size={17} aria-hidden="true"/>} endsText
        run={() => gestures.growMindMap(target.id, 'sibling')}/>}
    </BarGroup>}
    {labelControls(target)}
    <BarGroup>
      <ColorControl id="fill" label={t('Couleur de remplissage')} kind="fill" transparent opacity value={canonicalFillColor(objectBodyFill(target))} choose={fill => update({ fill })}/>
      <ColorControl id="stroke" label={t('Couleur du contour')} kind="stroke" transparent opacity value={lineInk(target)} choose={stroke => update({ stroke })}/>
      <WidthControl label={t('Épaisseur du contour')} none value={target.strokeWidth ?? 1.8} change={strokeWidth => update({ strokeWidth })}/>
    </BarGroup>
    <BarGroup><ShapeControl shape={shapeOf(target)} choices={[]} figures={editing.looks} change={shape => update(shapeFields(shape, target))}/></BarGroup>
  </>;

  function connectorControls(line: BoardObject) {
    const style = connectionLabelStyle(line);
    return <>
      <ConnectorControls line={line} shapes={editing.shapes} looks={editing.looks} change={patch => update(patch as VisitorPatch)}/>
      {line.text && <TextControls whole={label(line)} ink={canonicalFillColor(style.color)}
        size={<FontSizeControl label={t('Taille du texte')} value={style.size} change={fontSize => { if (fontSize !== null) update({ fontSize }); }}/>}/>}
      <BarGroup><BarAction label={t('Modifier le libellé')} icon={<TextCursorInput size={17} aria-hidden="true"/>} run={() => editConnectionLabel(line)}/></BarGroup>
    </>;
  }

  const drawingControls = (drawing: BoardObject) => <BarGroup>
    <ColorControl id="stroke" label={t('Couleur du trait')} kind="stroke" value={lineInk(drawing)} choose={color => update({ color, stroke: color })}/>
    <WidthControl label={t('Épaisseur du trait')} value={drawing.strokeWidth ?? 2.5} change={strokeWidth => update({ strokeWidth })}/>
  </BarGroup>;

  const imageControls = (image: BoardObject) => <BarGroup>
    <BarPanel key={`caption:${image.id}`} id="caption" label={hasImageCaption(image) ? t('Modifier la légende') : t('Ajouter une légende')}
      icon={<Captions size={17} aria-hidden="true"/>} className={hasImageCaption(image) ? 'object-bar__button--set' : ''}>
      {close => <ImageCaption key={image.id} image={image} close={() => close(true)} save={(target, { caption, description }) => {
        const patch = { ...(caption !== (target.text ?? '') && { text: caption }), ...(description !== (target.imageAlt ?? '') && { imageAlt: description || null }) };
        // La barre peut se fermer parce que la liaison vient de tomber : ce qui était écrit reste à copier.
        if (Object.keys(patch).length && !change(() => patch as VisitorPatch, [target])) for (const text of [patch.text, patch.imageAlt]) editing.keepDraft(text ?? '');
      }}/>}
    </BarPanel>
    {hasImageCaption(image) && <BarAction label={imageCaptionHidden(image) ? t('Afficher la légende') : t('Masquer la légende')}
      icon={imageCaptionHidden(image) ? <CaptionsOff size={17} aria-hidden="true"/> : <Eye size={17} aria-hidden="true"/>}
      run={() => update(imageCaptionPatch(!imageCaptionHidden(image)))}/>}
  </BarGroup>;

  function tableControls(table: BoardObject) {
    const { selection: cells } = gestures.tableCells!;
    const change = (change: TableContentChange | string) => {
      gestures.changeTable(table.id, current => current.text === table.text && JSON.stringify(current.points) === JSON.stringify(table.points)
        ? change : t('Le tableau vient de changer. Réessayez.'));
      if (typeof change === 'string') return;
      if (change.order) gestures.setOpenedCells(null);
      else if (cells && change.rows) {
        const { row, column } = tableRange(layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h }).style, cells.anchor, cells.focus);
        gestures.setOpenedCells({ id: table.id, anchor: { row, column }, focus: { row, column } });
      }
    };
    return <>
      <TableTextControls table={table} selection={cells} busy={false} change={change}
        update={look => { if (look.fontSize === undefined) update(look); else gestures.changeTable(table.id, () => ({ look })); }}/>
      <TableControls table={table} selection={cells} busy={false} update={update} change={change}/>
    </>;
  }

  function groupControls() {
    const common = <T,>(read: (target: BoardObject) => T) => {
      const value = read(selection[0]);
      return selection.every(target => read(target) === value) ? value : null;
    };
    const units = arrangementUnitCount([...selection]);
    const run = (command: Arrangement) => gestures.submit(arrange(objects, [...selection], command).map(({ objectId, patch }) =>
      ({ id: crypto.randomUUID(), kind: 'update' as const, objectId, patch })));
    const noted = selection.some(({ type }) => type === 'sticky');
    const notes = selection.every(({ type }) => type === 'sticky');
    const aligned = units > 1 && !selection.some(target => target.type === 'frame' || isConnectionLine(target));
    const written = selection.every(target => target.type === 'sticky' || target.type === 'text' || isShape(target));
    const filled = selection.every(target => target.type === 'sticky' || isShape(target));
    const outlined = selection.every(isShape);
    const drawn = selection.every(target => target.type === 'pen' || isConnectionLine(target));
    const shownSize = (target: BoardObject) => target.type === 'sticky' ? target.fontSize ?? noteSize(target, editing.formats.get(target.id)) : textStyle(target).fontSize;
    const automaticSizes = selection.every(target => target.type === 'sticky' || takesAutomaticSize(target));
    const size = common(automaticSizes ? target => target.fontSize : shownSize);
    return <>
      <BarGroup>
        <FilterControl objects={selection} choose={select}/>
        {units > 1 && <ArrangeControl kind="arrange" commands={packings} run={run}/>}
        {aligned && <ArrangeControl kind="align" commands={alignments.filter(([command]) => units > 2 || command !== 'spread-x' && command !== 'spread-y')} run={run}/>}
      </BarGroup>
      {written && <TextControls ink={noted ? undefined : common(target => canonicalFillColor(ink(target).foreground))}
        whole={styledTextTarget({ bold: common(target => target.fontWeight === 'bold') ?? 'mixed', italic: common(target => target.fontStyle === 'italic') ?? 'mixed',
          color: noted ? undefined : selection.every(hasAutomaticInk) ? '' : common(target => canonicalFillColor(ink(target).foreground)) ?? 'mixed', apply: patch => update(labelStylePatch(patch)) })}
        size={<FontSizeControl label={notes ? t('Taille du texte des post-it sélectionnés') : t('Taille du texte')} auto={automaticSizes} value={size ?? undefined} shown={common(shownSize) ?? undefined} mixed={size === null}
          change={fontSize => { if (fontSize !== null || automaticSizes) update({ fontSize } as VisitorPatch); }}
          step={direction => change(target => {
            const fontSize = steppedFontSize(shownSize(target), direction);
            return fontSize === undefined ? undefined : { fontSize };
          })}/>}
        align={<AlignControl value={common(target => textStyle(target, isBpmnShape(target.shape)).textAlign)} change={textAlign => update({ textAlign })}/>}/>}
      <BarGroup>
        {notes && editing.appearance && <BarAction label={t('Bordure des post-it')} icon={<Square size={17} strokeWidth={3} aria-hidden="true"/>}
          pressed={common(stickyBorderEnabled) ?? 'mixed'} run={() => update({ strokeWidth: selection.every(stickyBorderEnabled) ? 0 : 2 })}/>}
        {filled && <ColorControl id="fill" label={notes ? t('Couleur des post-it') : t('Couleur de remplissage')} kind="fill" opacity value={common(target => canonicalFillColor(objectBodyFill(target)))}
          choose={fill => update({ fill })}/>}
        {outlined && <ColorControl id="stroke" label={t('Couleur du contour')} kind="stroke" transparent opacity value={common(lineInk)} choose={stroke => update({ stroke })}/>}
        {outlined && <WidthControl label={t('Épaisseur du contour')} none value={common(target => target.strokeWidth ?? 1.8)} change={strokeWidth => update({ strokeWidth })}/>}
        {drawn && <ColorControl id="stroke" label={t('Couleur du trait')} kind="stroke" value={common(lineInk)}
          choose={color => change(() => ({ color, stroke: color }))}/>}
        {drawn && <WidthControl label={t('Épaisseur du trait')} value={common(target => target.strokeWidth ?? 2.5)} change={strokeWidth => update({ strokeWidth })}/>}
        {notes && editing.appearance && noteTags(t('Étiquettes de la sélection'))}
      </BarGroup>
      {notes && <BarGroup>
        {editing.appearance && <TypeControl choices={noteFormats()}/>}
        <ResizeControl choices={[
          { label: t('Taille par défaut'), run: () => change(note => stickySize(stickyFormat(note), 'original')) },
          { label: t('Comme le plus grand'), run: () => resizeLike((one, other) => one.w * one.h >= other.w * other.h) },
          { label: t('Comme le plus petit'), run: () => resizeLike((one, other) => one.w * one.h <= other.w * other.h) },
        ]}/>
      </BarGroup>}
    </>;
  }
  /** Chaque post-it garde son format : seule la surface devient celle du modèle. */
  function resizeLike(prefers: (one: BoardObject, other: BoardObject) => boolean) {
    const model = selection.reduce((best, note) => prefers(best, note) ? best : note);
    change(note => {
      if (stickyFormat(note) === stickyFormat(model)) return { w: model.w, h: model.h };
      const { w, h } = stickySize(stickyFormat(note), 'original');
      const scale = Math.sqrt(model.w * model.h / (w * h));
      return { w: Math.round(w * scale), h: Math.round(h * scale) };
    });
  }

  if (!object) return;
  const single = selection.length === 1;
  const content = !single ? groupControls() : object.type === 'sticky' ? noteControls(object) : object.type === 'text' ? labelControls(object)
    : isShape(object) ? shapeControls(object) : isConnectionLine(object) ? connectorControls(object)
      : object.type === 'frame' ? <AreaControls frame={object} busy={false} change={patch => update(patch as VisitorPatch)}/>
        : object.type === 'table' ? tableControls(object) : object.type === 'image' ? imageControls(object)
          : object.type === 'pen' ? drawingControls(object) : null;
  return <ObjectBar pinned={more} focusCanvas={focusCanvas} label={t('Mise en forme de la sélection')} kind={single ? object.type : undefined}
    owner={JSON.stringify([editing.scope, selection.map(({ id }) => id), gestures.tableCells?.selection])}>
    {move && <BarGroup key="lead"><MoveHandle objectId={move.object.id} run={move.run}
      label={!single ? t('Déplacer la sélection') : object.type === 'sticky' ? t('Déplacer le post-it') : t('Déplacer l’objet')}/></BarGroup>}
    {content}
  </ObjectBar>;
}
