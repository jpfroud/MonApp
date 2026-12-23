import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CloudOff, Copy, Trash2 } from 'lucide-react';
import { textStyle } from '../canvas-object-style';
import type { BoardObject, Point } from '../model';
import ColorControl from '../object-bar/ColorControl';
import ObjectBar, { BarAction, BarGroup } from '../object-bar/ObjectBar';
import { ResizeControl, TypeControl, typeIcon } from '../object-bar/SelectionControls';
import { defaultStickyDimensions, stickyFormat, stickyFormatPatch, stickySize, stickySizeOptions, type StickyFormat } from '../sticky-appearance';
import { stickyTextFont, stickyTextLayout } from '../sticky-text-layout';
import { privateNoteLimits, type PrivateNote, type PrivateOutline } from './private-mode-api';
import type { PrivateMode } from './use-private-mode';
import './private-mode.css';

const dragThreshold = 4;
const copyRefused = 'Le navigateur a refusé la copie. Ouvrez le post-it, puis copiez son texte.';
const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
type Box = Pick<PrivateNote, 'x' | 'y' | 'w' | 'h'>;

const asObject = (note: PrivateNote): BoardObject => ({ id: `private:${note.id}`, type: 'sticky', x: note.x, y: note.y, w: note.w, h: note.h,
  text: note.text, color: note.color, shape: note.round ? 'ellipse' : 'rounded-rectangle' });
/** Ses notes, et la place de celles des autres, en objets simples. */
export const privateObjects = (notes: readonly PrivateNote[] = [], outlines: readonly PrivateOutline[] = []): BoardObject[] => [
  ...outlines.map((outline, index): BoardObject => ({ ...outline, id: `private-outline:${index}`, type: 'rect', fill: '#dfe6ec', stroke: '#7a8b99' })),
  ...notes.map(asObject)];
/** Un post-it du tableau devient une note privée, avec sa forme, sa taille et sa couleur. */
export function privateNoteFrom({ x, y, w, h, text, fill, color, shape }: BoardObject): PrivateNote {
  const paper = (fill ?? color ?? '').slice(0, 7);
  const side = (value: number) => Math.round(Math.min(privateNoteLimits.maxSide, Math.max(privateNoteLimits.minSide, value)));
  return { id: crypto.randomUUID(), x, y, w: side(w), h: side(h), text: text ?? '', color: /^#[\da-f]{6}$/iu.test(paper) ? paper : '#fff1a5', round: shape === 'ellipse' };
}

function resized(note: Box, [sx, sy]: readonly [number, number], dx: number, dy: number, free: boolean): Box {
  const clamp = (value: number) => Math.round(Math.min(privateNoteLimits.maxSide, Math.max(40, value)));
  let w = note.w + dx * sx;
  let h = note.h + dy * sy;
  if (!free) {
    const scale = Math.max(w / note.w, h / note.h, 40 / Math.min(note.w, note.h));
    w = note.w * scale;
    h = note.h * scale;
  }
  w = clamp(w);
  h = clamp(h);
  return { w, h, x: sx < 0 ? note.x + note.w - w : note.x, y: sy < 0 ? note.y + note.h - h : note.y };
}

function Note({ note, mode, saved, readOnly, surface }: { note: PrivateNote; mode: PrivateMode; saved: boolean; readOnly: boolean; surface: () => HTMLElement | null }) {
  const selected = mode.selectedId === note.id;
  const editing = mode.editingId === note.id && !readOnly;
  const { endTyping } = mode;
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const gesture = useRef<{ pointer: number; from: Point; box: Box; corner?: readonly [number, number]; moved: boolean; wasSelected: boolean }>(undefined);
  const before = useRef(note);
  const opened = useRef<PrivateNote>(undefined);
  const [moving, setMoving] = useState<Box>();
  const box = moving ?? note;
  const object = asObject({ ...note, ...box });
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

  function down(event: ReactPointerEvent<HTMLElement>, corner?: readonly [number, number]) {
    if (event.button !== 0 || !event.isPrimary || editing && !corner) return;
    event.stopPropagation();
    const wasSelected = selected;
    if (!selected) mode.select(note.id);
    root.current?.focus({ preventScroll: true });
    if (readOnly) return;
    event.preventDefault();
    root.current?.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, box: { x: note.x, y: note.y, w: note.w, h: note.h }, corner, moved: false, wasSelected };
  }
  function target(event: ReactPointerEvent<HTMLElement>) {
    const { current } = gesture;
    if (!current || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.from.x;
    const dy = event.clientY - current.from.y;
    if (!current.moved && Math.hypot(dx, dy) < dragThreshold) return;
    current.moved = true;
    const scale = Number(getComputedStyle(event.currentTarget).getPropertyValue('--canvas-zoom')) || 1;
    return current.corner ? resized(current.box, current.corner, dx / scale, dy / scale, !note.round && current.box.w !== current.box.h)
      : { ...current.box, x: current.box.x + dx / scale, y: current.box.y + dy / scale };
  }
  function up(event: ReactPointerEvent<HTMLElement>) {
    const { current } = gesture;
    if (!current || current.pointer !== event.pointerId) return;
    const next = target(event);
    gesture.current = undefined;
    setMoving(undefined);
    if (next) mode.change(note.id, next);
    // Au toucher, un second appui ouvre la saisie, comme sur un post-it du tableau.
    else if (current.wasSelected && !current.corner && event.pointerType !== 'mouse') mode.select(note.id, true);
  }
  function endEditing(keep: boolean) {
    mode.select(keep ? note.id : undefined);
    if (keep) root.current?.focus({ preventScroll: true });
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
      void copyText();
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); mode.select(undefined); surface()?.focus({ preventScroll: true }); return; }
    if (readOnly) return;
    if (command && key === 'd') { event.preventDefault(); event.stopPropagation(); duplicate(mode, note); return; }
    const step = event.shiftKey ? 10 : 1;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (move) mode.change(note.id, { x: note.x + move[0], y: note.y + move[1] });
    else if (event.key === 'Enter' || event.key === 'F2') mode.select(note.id, true);
    else if (event.key === 'Delete' || event.key === 'Backspace') mode.remove(note.id);
    else if (event.key.length === 1 && !command && !event.altKey && event.key !== ' ') {
      opened.current = note;
      mode.select(note.id, true);
      mode.change(note.id, { text: note.text + event.key }, true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <div ref={root} className="private-note" role="group" tabIndex={0} aria-label={`Mon post-it privé${note.text ? ` : ${note.text}` : ', vide'}${saved ? '' : ', enregistrement en attente'}`}
    data-private-note={note.id} data-selected={selected || undefined} data-round={note.round || undefined} data-unsaved={!saved || undefined}
    style={{ left: box.x, top: box.y, width: box.w, height: box.h, background: note.color, color: textStyle(object).textColor }}
    onPointerDown={event => down(event)} onPointerMove={event => { const next = target(event); if (next) setMoving(next); }} onPointerUp={up}
    onPointerCancel={() => { gesture.current = undefined; setMoving(undefined); }}
    onDoubleClick={event => { event.stopPropagation(); if (!readOnly) mode.select(note.id, true); }}
    onFocus={event => { if (event.target === root.current && !selected) mode.select(note.id); }} onKeyDown={onKeyDown}>
    {editing ? <textarea ref={field} aria-label="Texte du post-it privé" value={note.text} maxLength={privateNoteLimits.text} spellCheck
      style={type} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
      onChange={event => mode.change(note.id, { text: event.target.value }, true)}
      onBlur={event => { if (event.relatedTarget !== root.current && document.hasFocus()) endEditing(false); }}/>
      : <p aria-hidden="true" style={type}>{layout.lines.join('\n')}</p>}
    {!saved && mode.offline && <span className="private-note__state" title="Enregistrement en attente"><CloudOff size={14} aria-hidden="true"/></span>}
    {selected && !editing && !readOnly && corners.map(corner => <span key={corner.join()} className="private-note__corner" aria-hidden="true"
      data-corner={corner.join()} style={{ left: corner[0] < 0 ? 0 : '100%', top: corner[1] < 0 ? 0 : '100%', cursor: corner[0] === corner[1] ? 'nwse-resize' : 'nesw-resize' }}
      onPointerDown={event => down(event, corner)}/>)}
  </div>;
}

function duplicate(mode: PrivateMode, note: PrivateNote) {
  const copy = { ...note, id: crypto.randomUUID(), x: note.x + note.w + 24 };
  if (mode.add([copy])) mode.select(copy.id);
}

/** Notes de cette personne et contours des autres, posés dans le repère du tableau. */
export default function PrivateNotes({ mode, surface, interactive, readOnly }: {
  mode: PrivateMode; surface: () => HTMLElement | null;
  /** Faux pendant qu’un autre outil est armé : les clics vont au tableau. */
  interactive: boolean; readOnly: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const { selectedId, select } = mode;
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
      if (event.target instanceof Element && !event.target.closest('.private-note, .private-note-bar')) select(undefined);
    };
    document.addEventListener('pointerdown', leave, true);
    return () => document.removeEventListener('pointerdown', leave, true);
  }, [selectedId, select]);

  return <div ref={layer} className="private-notes" data-inert={!interactive || undefined}>
    {mode.outlines.map((outline, index) => <div key={index} className="private-outline" data-testid="private-outline" aria-hidden="true"
      style={{ left: outline.x, top: outline.y, width: outline.w, height: outline.h }}/>)}
    {mode.notes.map(note => <Note key={note.id} note={note} mode={mode} saved={!mode.unsavedIds.has(note.id)} readOnly={readOnly} surface={surface}/>)}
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
  const format = stickyFormat(object);
  const formats: [StickyFormat, string, number, number][] = [['square', 'Post-it carré', 1, 1], ['rectangle', 'Post-it rectangulaire', 5, 3], ['round', 'Post-it rond', 1, 1]];
  return <div ref={bar} className="private-note-bar">
    <ObjectBar label="Post-it privé" owner={note.id} focusCanvas={focusCanvas}>
      <BarGroup><ColorControl id="private-fill" label="Couleur du post-it" kind="fill" value={note.color} choose={color => mode.change(note.id, { color: color.slice(0, 7) })}/></BarGroup>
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
      <BarGroup>
        <BarAction label="Dupliquer" icon={<Copy size={17} aria-hidden="true"/>} run={() => duplicate(mode, note)}/>
        <BarAction label="Supprimer" icon={<Trash2 size={17} aria-hidden="true"/>} run={() => { mode.remove(note.id); focusCanvas(); }}/>
      </BarGroup>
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
