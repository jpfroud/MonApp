import { followedTable } from '../../server/table-extras.mjs';
import { isReturnedTouch } from '../touch/pinch-handover';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CloudOff, Copy, Trash2 } from 'lucide-react';
import type { BoardPaper } from '../board-background';
import { canvasInk, hasAutomaticInk, paperUnder, textStyle } from '../canvas-object-style';
import type { BoardObject, Point } from '../model';
import FontSizeControl, { steppedFontSize } from '../object-bar/FontSizeControl';
import { WidthControl } from '../object-bar/LineControls';
import ColorControl from '../object-bar/ColorControl';
import ObjectBar, { BarAction, BarGroup } from '../object-bar/ObjectBar';
import { ResizeControl, TypeControl, typeIcon } from '../object-bar/SelectionControls';
import { isGridArea } from '../grid-area';
import { inside, unaimedPlace } from '../unaimed-place';
import { defaultStickyDimensions, nextStickyPlace, stickyFormat, stickyFormatPatch, stickySize, stickySizeOptions, type StickyFormat } from '../sticky-appearance';
import { stickyTextFont, stickyTextLayout } from '../sticky-text-layout';
import { holdsContent, privateNoteLimits, type PrivateNote, type PrivateObject, type PrivateOutline } from './private-mode-api';
import type { PrivateMode } from './use-private-mode';
import PrivatePicture, { PrivateHitArea, useWorldZoom, type PrivateDrawing } from './PrivatePicture';
import { asObject, isPrivateLine, isPrivateTable, isTraced, isWritable, privateKind, privateName, privateWords, scaledObject, tracedBox } from './private-object';
import PrivateTableCells from './PrivateTableCells';
import './private-mode.css';
import { t } from '../i18n/text.ts';

const dragThreshold = 4;
const copyRefused = t('Le navigateur a refusé la copie. Ouvrez le post-it, puis copiez son texte.');
const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
type Box = Pick<PrivateNote, 'x' | 'y' | 'w' | 'h'>;

/** Ses notes, et la place de celles des autres, en objets simples. */
export const privateObjects = (notes: readonly PrivateNote[] = [], outlines: readonly PrivateOutline[] = []): BoardObject[] => [
  ...outlines.map((outline, index): BoardObject => ({ ...outline, id: `private-outline:${index}`, type: 'rect', fill: '#dfe6ec', stroke: '#7a8b99' })),
  ...notes.map(asObject)];
/** L’aperçu garde les proportions exactes, donc les mêmes lignes ; seule la taille enregistrée est entière. */
function resized(note: Box, [sx, sy]: readonly [number, number], dx: number, dy: number, whole: boolean): Box {
  const clamp = (value: number) => (whole ? Math.round : Number)(Math.min(privateNoteLimits.maxSide, Math.max(40, value)));
  // Comme sur le tableau, un post-it garde ses proportions.
  const scale = Math.min(privateNoteLimits.maxSide / Math.max(note.w, note.h),
    Math.max((note.w + dx * sx) / note.w, (note.h + dy * sy) / note.h, 40 / Math.min(note.w, note.h)));
  const w = clamp(note.w * scale), h = clamp(note.h * scale);
  return { w, h, x: sx < 0 ? note.x + note.w - w : note.x, y: sy < 0 ? note.y + note.h - h : note.y };
}

/** Taille d’un texte, d’une forme ou d’un dessin. Un texte ne change que de largeur : sa hauteur suit ses lignes. */
function resizedObject(note: PrivateNote, corner: readonly [number, number], dx: number, dy: number): Partial<PrivateNote> {
  const [sx, sy] = corner;
  const side = (size: number, minimum: number) => Math.round(Math.min(100_000, Math.max(minimum, size)));
  if (note.object?.type === 'text') {
    const w = side(note.w + dx * sx, 40);
    return { w, x: sx < 0 ? note.x + note.w - w : note.x };
  }
  let w = side(note.w + dx * sx, 8), h = side(note.h + dy * sy, 8);
  if (note.object?.type === 'pen' || note.object?.type === 'image') {
    const scale = Math.max(note.w ? w / note.w : 0, note.h ? h / note.h : 0);
    w = Math.round(note.w * scale);
    h = Math.round(note.h * scale);
  }
  return { w, h, x: sx < 0 ? note.x + note.w - w : note.x, y: sy < 0 ? note.y + note.h - h : note.y, object: scaledObject(note, w, h) };
}

/** Une extrémité du trait suit le pointeur, l’autre reste en place. */
function movedEnd(note: PrivateNote, end: number, dx: number, dy: number): Partial<PrivateNote> {
  const points = (note.object?.points ?? []).map(({ x, y }, index) => ({ x: Math.round(note.x + x + (index === end ? dx : 0)), y: Math.round(note.y + y + (index === end ? dy : 0)) }));
  const { points: placed, ...box } = tracedBox(points);
  return { ...box, object: { ...note.object!, points: placed } };
}

function Note({ note, mode, saved, readOnly, surface, drawing, zoom, paper, follow }: { note: PrivateNote; mode: PrivateMode; saved: boolean; readOnly: boolean; surface: () => HTMLElement | null;
  drawing: PrivateDrawing; zoom: number; paper?: BoardPaper;
  /** Ouvre à la saisie le post-it suivant. */
  follow: (note: PrivateNote) => void }) {
  const selected = mode.selectedId === note.id;
  const editing = mode.editingId === note.id && !readOnly && (isWritable(note) || isPrivateTable(note) && note.object?.text !== undefined);
  const { endTyping } = mode;
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const gesture = useRef<{ pointer: number; from: Point; box: PrivateNote; corner?: readonly [number, number]; end?: number; moved: boolean; wasSelected: boolean }>(undefined);
  const before = useRef(note);
  const opened = useRef<PrivateNote>(undefined);
  const cellAt = useRef<Point>(undefined);
  const [moving, setMoving] = useState<Partial<PrivateNote>>();
  const box = { ...note, ...moving };
  const object = asObject(box);
  const shown = { ...object, x: 0, y: 0 };
  const layout = stickyTextLayout(object);
  const type = { inset: `${layout.paddingTop + layout.offset}px ${layout.padding}px 0`, fontFamily: stickyTextFont, fontSize: layout.size, fontWeight: layout.weight, lineHeight: `${layout.leading}px` };

  useLayoutEffect(() => {
    if (!editing) return;
    before.current = opened.current ?? note;
    opened.current = undefined;
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(note.text.length, note.text.length);
    // La saisie commence une fois ; elle s’enregistre et s’annule d’un bloc, quelle que soit la façon de la quitter.
    return () => endTyping(note.id, before.current);
  }, [editing]);
  // Un texte prend la hauteur de ses lignes, écrit ici ou depuis la liste.
  const height = note.object?.type === 'text' && !moving ? Math.ceil(drawing.textHeight(object)) : undefined;
  useEffect(() => { if (height !== undefined && !readOnly) mode.change(note.id, { h: height }, true); }, [height]);
  // Le clavier suit la note choisie (copie, note rétablie) ; une note qui disparaît le rend au tableau.
  useEffect(() => {
    if (!selected || editing) return;
    const { activeElement } = document;
    if (activeElement === document.body || activeElement === surface() || activeElement?.matches('.private-note')) root.current?.focus({ preventScroll: true });
  }, [selected]);
  useLayoutEffect(() => {
    const { current } = root;
    return () => { if (current?.contains(document.activeElement)) surface()?.focus({ preventScroll: true }); };
  }, [surface]);

  function down(event: ReactPointerEvent<HTMLElement>, corner?: readonly [number, number], end?: number) {
    if (event.button !== 0 || !event.isPrimary || editing && !corner && end === undefined) return;
    event.stopPropagation();
    const wasSelected = selected;
    if (!selected) mode.select(note.id);
    root.current?.focus({ preventScroll: true });
    if (readOnly) return;
    event.preventDefault();
    // Le cadre d’un trait laisse passer les clics : c’est le trait lui-même qui retient le pointeur.
    (isTraced(note) ? event.target as Element : root.current)?.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, box: note, corner, end, moved: false, wasSelected };
  }
  function target(event: ReactPointerEvent<HTMLElement>, dropped = false) {
    const { current } = gesture;
    if (!current || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.from.x;
    const dy = event.clientY - current.from.y;
    if (!current.moved && Math.hypot(dx, dy) < dragThreshold) return;
    current.moved = true;
    const scale = Number(getComputedStyle(event.currentTarget).getPropertyValue('--canvas-zoom')) || 1;
    if (current.end !== undefined) return movedEnd(current.box, current.end, dx / scale, dy / scale);
    if (current.corner && note.object) return resizedObject(current.box, current.corner, dx / scale, dy / scale);
    return current.corner ? resized(current.box, current.corner, dx / scale, dy / scale, dropped)
      : { x: current.box.x + dx / scale, y: current.box.y + dy / scale };
  }
  function up(event: ReactPointerEvent<HTMLElement>) {
    const { current } = gesture;
    if (!current || current.pointer !== event.pointerId) return;
    const next = target(event, true);
    gesture.current = undefined;
    setMoving(undefined);
    if (next) mode.change(note.id, next);
    // Au toucher, un second appui ouvre la saisie, comme sur un post-it du tableau.
    else if (current.wasSelected && !current.corner && isPrivateTable(note) && event.pointerType !== 'mouse') openCell(event);
    else if (current.wasSelected && !current.corner && isWritable(note) && event.pointerType !== 'mouse') mode.select(note.id, true);
  }
  function endEditing(keep: boolean) {
    mode.select(keep ? note.id : undefined);
    if (keep) root.current?.focus({ preventScroll: true });
  }
  /** Ouvre la cellule visée, ou la première. */
  function openCell(event?: { clientX: number; clientY: number }) {
    const frame = root.current?.getBoundingClientRect();
    cellAt.current = event && frame && { x: (event.clientX - frame.x) / frame.width * note.w, y: (event.clientY - frame.y) / frame.height * note.h };
    mode.select(note.id, true);
  }
  async function copyText() {
    let refused = false;
    try { await navigator.clipboard.writeText(note.text); } catch { refused = true; }
    mode.setError(error => refused ? copyRefused : error === copyRefused ? '' : error);
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (editing) {
      event.stopPropagation();
      if (event.key === 'Escape' || event.key === 'Enter' && command) { event.preventDefault(); endEditing(true); }
      // Comme sur le tableau : un post-it écrit ouvre le suivant, un post-it vide rend la touche au navigateur.
      else if (event.key === 'Tab' && !event.shiftKey && !command && !event.altKey && !note.object && note.text.trim()) {
        event.preventDefault();
        if (event.repeat) return;
        // Le texte s’enregistre avant l’ajout : annuler retire d’abord la note vide, puis seulement ce texte.
        endTyping(note.id, before.current);
        before.current = note;
        follow(note);
      }
      return;
    }
    if (event.target !== root.current) return;
    if (command && (key === 'z' || key === 'y')) {
      event.preventDefault();
      event.stopPropagation();
      if (key === 'y' || event.shiftKey) mode.redo(); else mode.undo();
      return;
    }
    if (command && key === 'c') {
      // Une sélection du tableau ne doit pas partir à la place du texte de la note.
      event.stopPropagation();
      event.preventDefault();
      if (!holdsContent(note)) void copyText();
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); mode.select(undefined); surface()?.focus({ preventScroll: true }); return; }
    if (readOnly) return;
    if (command && key === 'd') { event.preventDefault(); event.stopPropagation(); duplicate(mode, note); return; }
    const step = event.shiftKey ? 10 : 1;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (move) mode.change(note.id, { x: note.x + move[0], y: note.y + move[1] });
    else if ((event.key === 'Enter' || event.key === 'F2') && isPrivateTable(note)) openCell();
    else if ((event.key === 'Enter' || event.key === 'F2') && isWritable(note)) mode.select(note.id, true);
    else if (event.key === 'Delete' || event.key === 'Backspace') mode.remove(note.id);
    else if (event.key.length === 1 && isWritable(note) && !command && !event.altKey && event.key !== ' ') {
      opened.current = note;
      mode.select(note.id, true);
      mode.change(note.id, { text: note.text + event.key }, true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const spoken = privateWords(note) ? t('{name} : {words}', { name: privateName(note), words: privateWords(note) })
    : isTraced(note) || holdsContent(note) ? privateName(note) : t('{name}, vide', { name: privateName(note) });
  return <div ref={root} className="private-note" data-yields-pinch="" role="group" tabIndex={0} aria-label={saved ? spoken : t('{name}, enregistrement en attente', { name: spoken })}
    data-private-note={note.id} data-selected={selected || undefined} data-round={note.round || undefined} data-unsaved={!saved || undefined} data-kind={note.object?.type} data-traced={isTraced(note) || undefined}
    style={{ left: box.x, top: box.y, width: box.w, height: box.h, ...(!note.object && { background: note.color, color: textStyle(object).textColor }) }}
    onPointerDown={event => down(event)} onPointerMove={event => { const next = target(event); if (next) setMoving(next); }} onPointerUp={up}
    onPointerCancel={() => { gesture.current = undefined; setMoving(undefined); }}
    onDoubleClick={event => { event.stopPropagation(); if (readOnly) return; if (isPrivateTable(note)) openCell(event); else if (isWritable(note)) mode.select(note.id, true); }}
    onFocus={event => { if (event.target === root.current && !selected) mode.select(note.id); }} onKeyDown={onKeyDown}>
    {note.object && <PrivatePicture object={shown} drawing={drawing} zoom={zoom} paper={paper} editing={editing && !isPrivateTable(note)}/>}
    {isTraced(note) && <PrivateHitArea object={shown}/>}
    {editing && isPrivateTable(note) ? <PrivateTableCells object={shown} from={cellAt.current} close={endEditing} refuse={mode.setError}
      save={text => mode.change(note.id, { object: { ...note.object!, ...followedTable(note.object!, text), content: undefined } })}/>
      : editing ? <textarea ref={field} aria-label={!note.object ? t('Texte du post-it privé') : note.object.type === 'text' ? t('Texte privé') : t('Texte de la forme privée')} value={note.text} maxLength={privateNoteLimits.text} spellCheck
      style={note.object ? drawing.editorStyle(shown, note.text, paper) : type} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
      onPaste={event => mode.pasted(event.currentTarget, event.clipboardData.getData('text/plain'))}
      onChange={event => mode.change(note.id, { text: event.target.value }, true)}
      onBlur={event => { if (event.relatedTarget !== root.current && document.hasFocus()) endEditing(false); }}/>
      : !note.object && <p aria-hidden="true" style={type}>{layout.lines.join('\n')}</p>}
    {!saved && mode.offline && <span className="private-note__state" title={t('Enregistrement en attente')}><CloudOff size={14} aria-hidden="true"/></span>}
    {selected && !readOnly && isPrivateLine(note) && shown.points?.map((point, index) => <span key={index} className="private-note__corner" data-end={index} aria-hidden="true"
      style={{ left: point.x, top: point.y, cursor: 'move' }} onPointerDown={event => down(event, undefined, index)}/>)}
    {selected && !editing && !readOnly && !isPrivateLine(note) && corners.map(corner => <span key={corner.join()} className="private-note__corner" aria-hidden="true"
      data-corner={corner.join()} style={{ left: corner[0] < 0 ? 0 : '100%', top: corner[1] < 0 ? 0 : '100%', cursor: corner[0] === corner[1] ? 'nwse-resize' : 'nesw-resize' }}
      onPointerDown={event => down(event, corner)}/>)}
  </div>;
}

function duplicate(mode: PrivateMode, note: PrivateNote) {
  const copy = { ...note, id: crypto.randomUUID(), x: note.x + note.w + 24 };
  if (mode.add([copy])) mode.select(copy.id);
}

/** Notes de cette personne et contours des autres, posés dans le repère du tableau. */
export default function PrivateNotes({ mode, surface, interactive, readOnly, drawing, paper, areas, occupied, limit, reveal }: {
  mode: PrivateMode; surface: () => HTMLElement | null;
  /** Faux pendant qu’un autre outil est armé : les clics vont au tableau. */
  interactive: boolean; readOnly: boolean;
  /** Le dessin du canevas, qui se charge à part. */
  drawing: PrivateDrawing;
  /** Encre des textes sans fond quand le tableau est sombre. */
  paper?: BoardPaper;
  /** Zones peintes du tableau : un texte privé se lit sur celle qu’il recouvre. */
  areas: readonly BoardObject[];
  /** Objets communs que la note suivante évite. */
  occupied: () => readonly BoardObject[];
  /** Bords du canevas, s’il en a. */
  limit: () => Box | undefined;
  /** Fait glisser la vue si la note suivante n’y tient pas en entier. */
  reveal: (box: Box) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const { selectedId, select } = mode;
  const zoom = useWorldZoom(layer);
  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    // La molette et le pincement du pavé tactile déplacent la vue même au-dessus d’une note.
    const forward = (event: WheelEvent) => {
      event.preventDefault();
      surface()?.dispatchEvent(new WheelEvent('wheel', event));
    };
    element.addEventListener('wheel', forward, { passive: false });
    return () => element.removeEventListener('wheel', forward);
  }, [surface]);
  useEffect(() => {
    if (!selectedId) return;
    const leave = (event: PointerEvent) => {
      // Un pincement commencé sur la note n’est pas un toucher ailleurs.
      if (isReturnedTouch(event)) return;
      if (event.target instanceof Element && !event.target.closest('.private-note, .private-note-bar')) select(undefined);
    };
    document.addEventListener('pointerdown', leave, true);
    return () => document.removeEventListener('pointerdown', leave, true);
  }, [selectedId, select]);

  function follow(note: PrivateNote) {
    const others = [...occupied(), ...privateObjects(mode.notes, mode.outlines)];
    const bounds = limit();
    const area = others.filter(object => object.type === 'frame' && inside(object, note)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    const place = nextStickyPlace(asObject(note), others, isGridArea(area) ? undefined : area);
    const next = { ...note, id: crypto.randomUUID(), x: Math.round(place.x), y: Math.round(place.y), text: '' };
    // Au bord d’un canevas borné, la suivante prend la place libre la plus proche : au-delà, on écrirait sans voir.
    if (bounds && !inside(bounds, next)) Object.assign(next, unaimedPlace(others, next, { limit: bounds }));
    if (!mode.add([next])) return;
    mode.select(next.id, true);
    reveal(next);
  }

  return <div ref={layer} className="private-notes" data-inert={!interactive || undefined}>
    {mode.outlines.map((outline, index) => <div key={index} className="private-outline" data-testid="private-outline" aria-hidden="true"
      style={{ left: outline.x, top: outline.y, width: outline.w, height: outline.h }}/>)}
    {mode.notes.map(note => <Note key={note.id} note={note} mode={mode} saved={!mode.unsavedIds.has(note.id)} readOnly={readOnly} surface={surface} drawing={drawing} zoom={zoom}
      paper={paper && paperUnder(asObject(note), areas, paper)} follow={follow}/>)}
  </div>;
}

/** Barre d’objet d’une note privée : les mêmes commandes qu’un post-it, sans étiquettes ni réactions. */
export function PrivateNoteBar({ mode, focusCanvas }: { mode: PrivateMode; focusCanvas: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const note = mode.notes.find(({ id }) => id === mode.selectedId);
  const id = note?.id;
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element || !id) return;
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const target = document.querySelector(`[data-private-note="${CSS.escape(id)}"]`);
      const host = element.offsetParent;
      if (!target || !host) return;
      const limits = host.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      const top = (document.querySelector('.private-bar')?.getBoundingClientRect().bottom ?? limits.top + 56) - limits.top + 8;
      const above = box.top - limits.top - element.offsetHeight - 14;
      const below = box.bottom - limits.top + 14;
      const y = above >= top ? above : Math.min(below, limits.height - element.offsetHeight - 72);
      const x = Math.max(8, Math.min(box.left - limits.left + (box.width - element.offsetWidth) / 2, limits.width - element.offsetWidth - 8));
      element.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(top, y))}px)`;
      element.style.visibility = 'visible';
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [id]);
  if (!note) return null;
  const object = asObject(note);
  const image = note.object?.type === 'image';
  const closing = <BarGroup>
    <BarAction label={t('Dupliquer')} icon={<Copy size={17} aria-hidden="true"/>} run={() => duplicate(mode, note)}/>
    <BarAction label={t('Supprimer')} icon={<Trash2 size={17} aria-hidden="true"/>} run={() => { mode.remove(note.id); focusCanvas(); }}/>
  </BarGroup>;
  if (image || isPrivateTable(note)) return <div ref={bar} className="private-note-bar">
    <ObjectBar label={image ? t('Image privée') : t('Tableau privé')} owner={note.id} focusCanvas={focusCanvas}>{closing}</ObjectBar>
  </div>;
  if (note.object) {
    const { object: kept } = note;
    const paint = (patch: Partial<PrivateObject>) => mode.change(note.id, { object: { ...kept, ...patch } });
    const written = kept.type === 'text';
    const shape = !written && !isTraced(note);
    const { fontSize, textColor } = textStyle(object);
    const ink = written ? textColor : object.stroke ?? object.color ?? '#33404b';
    return <div ref={bar} className="private-note-bar">
      <ObjectBar label={`${privateKind(note).charAt(0).toUpperCase()}${privateKind(note).slice(1)}`} owner={note.id} focusCanvas={focusCanvas}>
        <BarGroup>
          {shape && <ColorControl id="private-fill" label={t('Couleur de fond')} kind="fill" value={kept.fill ?? '#ffffff'} choose={fill => paint({ fill })}/>}
          <ColorControl id="private-ink" label={written ? t('Couleur du texte') : shape ? t('Couleur du contour') : t('Couleur du trait')} kind={written ? 'ink' : 'stroke'} value={ink}
            automatic={written ? { label: t('Automatique'), active: hasAutomaticInk(object), choose: () => paint({ textColor: canvasInk }) } : undefined}
            choose={color => paint(written ? { textColor: color } : shape ? { stroke: color } : { color, stroke: undefined })}/>
        </BarGroup>
        <BarGroup>{written ? <FontSizeControl label={t('Taille du texte')} value={fontSize} change={size => { if (size) paint({ fontSize: size }); }}
          step={direction => { const size = steppedFontSize(fontSize, direction); if (size) paint({ fontSize: size }); }}/>
          : <WidthControl label={shape ? t('Épaisseur du contour') : t('Épaisseur du trait')} value={kept.strokeWidth ?? 2.5} change={strokeWidth => paint({ strokeWidth })}/>}</BarGroup>
        {closing}
      </ObjectBar>
    </div>;
  }
  const format = stickyFormat(object);
  const formats: [StickyFormat, string, number, number][] = [['square', t('Post-it carré'), 1, 1], ['rectangle', t('Post-it rectangulaire'), 5, 3], ['round', t('Post-it rond'), 1, 1]];
  return <div ref={bar} className="private-note-bar">
    <ObjectBar label={t('Post-it privé')} owner={note.id} focusCanvas={focusCanvas}>
      <BarGroup><ColorControl id="private-fill" label={t('Couleur du post-it')} kind="fill" value={note.color} choose={color => mode.change(note.id, { color: color.slice(0, 7) })}/></BarGroup>
      <BarGroup>
        <TypeControl choices={formats.map(([value, label, w, h]) => ({ label, group: 'format', checked: value === format, icon: typeIcon(value === 'round' ? 'ellipse' : 'rectangle', w, h),
          run: () => {
            if (value === format) return;
            const { shape, ...size } = stickyFormatPatch(object, value);
            mode.change(note.id, { round: shape === 'ellipse', ...(size.w && size.h && { w: Math.round(size.w), h: Math.round(size.h) }) });
          } }))}/>
        <ResizeControl choices={stickySizeOptions.map(([size, label]) => {
          const next = stickySize(format, size);
          return { label, checked: note.w === next.w && note.h === next.h, run: () => mode.change(note.id, next) };
        })}/>
      </BarGroup>
      {closing}
    </ObjectBar>
  </div>;
}

/** Place libre pour une note ajoutée depuis la liste, sans viser le tableau. */
export function nextPrivateNote(notes: readonly PrivateNote[], center: Point): PrivateNote {
  const { w, h } = defaultStickyDimensions;
  const last = notes.at(-1);
  const spot = last ? { x: last.x + last.w + 24, y: last.y } : { x: center.x - w / 2, y: center.y - h / 2 };
  return { id: crypto.randomUUID(), ...spot, w, h, text: '', color: '#fff1a5', round: false };
}
