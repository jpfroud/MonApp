import { Circle, RectangleHorizontal, Square, X } from 'lucide-react';
import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { boardColorSwatches } from './SelectionColorSwatches';
import { defaultStickyDimensions, stickySize, type StickyFormat } from './sticky-appearance';
import type { Point, StickyGeometry } from './model';
import './sticky-palette.css';

const formats = [
  { id: 'rectangle', label: 'Rectangle', Icon: RectangleHorizontal },
  { id: 'square', label: 'Carré', Icon: Square },
  { id: 'round', label: 'Rond', Icon: Circle },
] as const;

export type StickyChoice = StickyGeometry & { color: string };
export type StickyPointer = Pick<PointerEvent, 'clientX' | 'clientY'>;
type Preview = Point & { width: number; height: number };
type Drag = StickyPointer & { id: number; moved: boolean; choice: StickyChoice };

export default function StickyPalette({ controls, initialSize, geometry, place, close, visitorEpoch, roundNotes, suspended }: {
  visitorEpoch?: symbol;
  roundNotes: boolean;
  suspended?: boolean;
  controls: HTMLElement;
  initialSize?: () => StickyGeometry | undefined;
  geometry: Ref<StickyGeometry>;
  place: (choice: StickyChoice, position: StickyPointer | undefined, commit: boolean) => Preview | undefined;
  close: () => void;
}) {
  // A visitor can open this palette before the previous resize receipt arrives.
  const [memberSize] = useState(() => visitorEpoch ? undefined : initialSize?.());
  const size: StickyGeometry = (visitorEpoch ? initialSize?.() : memberSize) ?? defaultStickyDimensions;
  const preferred = size.shape === 'ellipse' ? 'round' : size.w === size.h ? 'square' : 'rectangle';
  const [chosenFormat, setFormat] = useState<StickyFormat>();
  const format = chosenFormat === 'round' && !roundNotes ? preferred : chosenFormat ?? preferred;
  const dimensions: StickyGeometry = format === preferred ? size
    : { ...stickySize(format, 'original'), ...(format === 'round' && { shape: 'ellipse' }) };
  useImperativeHandle(geometry, () => dimensions);
  const firstColor = useRef<HTMLButtonElement>(null);
  const roundButton = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (button === document.activeElement) firstColor.current?.focus({ preventScroll: true });
    };
  }, []);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Preview & { choice: StickyChoice }>();

  function cancel() {
    if (!drag.current) return;
    drag.current = null;
    suppressClick.current = true;
    setPreview(undefined);
  }

  useLayoutEffect(() => {
    if (!roundNotes && drag.current?.choice.shape === 'ellipse') cancel();
  }, [roundNotes]);

  useLayoutEffect(() => {
    cancel();
    if (controls.contains(document.activeElement) || document.activeElement instanceof HTMLCanvasElement) {
      firstColor.current?.focus({ preventScroll: true });
    }
    const anotherContact = (event: PointerEvent) => {
      if (!drag.current || drag.current.id === event.pointerId) return;
      cancel();
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener('pointerdown', anotherContact, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('pointerdown', anotherContact, true);
      window.removeEventListener('blur', cancel);
    };
  }, [controls, visitorEpoch]);

  useLayoutEffect(() => {
    if (suspended) cancel();
  }, [suspended]);

  function track(event: ReactPointerEvent<HTMLButtonElement>, release: boolean) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    active.moved ||= Math.hypot(event.clientX - active.clientX, event.clientY - active.clientY) >= 5;
    if (release) drag.current = null;
    if (!active.moved) return;
    // A captured button can still receive a click after a drag, even when released off the canvas.
    suppressClick.current = true;
    const box = place(active.choice, event, release);
    setPreview(box && { ...box, choice: active.choice });
  }

  if (suspended) return null;
  return <>
    {createPortal(<div className="sticky-palette" role="group" aria-label="Créer un post-it"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}>
      <div className="sticky-palette-heading">
        <strong>Post-it</strong>
        <div className="sticky-palette-formats" role="group" aria-label="Format du post-it">
          {formats.filter(({ id }) => roundNotes || id !== 'round').map(({ id, label, Icon }) => <button key={id} type="button" aria-label={label}
            ref={id === 'round' ? roundButton : undefined} title={label} aria-pressed={format === id}
            onClick={() => setFormat(id)}><Icon aria-hidden="true" size={16}/></button>)}
        </div>
        <button type="button" aria-label="Quitter l’outil Note" title="Quitter l’outil Note (Échap)" onClick={close}>
          <X size={16} aria-hidden="true"/>
        </button>
      </div>
      <div className="sticky-palette-colors" data-format={format} onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
        const index = buttons.findIndex(button => button === event.target);
        event.preventDefault();
        buttons[(index + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length].focus();
      }}>
        {boardColorSwatches.map(({ value, label }, index) => {
          const choice = { color: value, ...dimensions };
          return <button key={value} type="button" ref={index === 0 ? firstColor : undefined}
            aria-label={`Post-it ${label}`} title={`Post-it ${label}`}
            onPointerDown={event => {
              if (event.button !== 0 || !event.isPrimary || drag.current) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              suppressClick.current = false;
              drag.current = { clientX: event.clientX, clientY: event.clientY, id: event.pointerId, moved: false, choice };
            }}
            onPointerMove={event => track(event, false)} onPointerUp={event => track(event, true)}
            onLostPointerCapture={cancel} onPointerCancel={cancel}
            onClick={event => {
              if (!drag.current && (!suppressClick.current || event.detail === 0)) place(choice, undefined, true);
            }}>
            <span style={{ backgroundColor: value }}/>
          </button>;
        })}
      </div>
      <p>Glissez une couleur ou cliquez pour créer au centre.</p>
    </div>, controls)}
    {preview && <div className="sticky-palette-preview" aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
      backgroundColor: preview.choice.color, borderRadius: preview.choice.shape === 'ellipse' ? '50%' : 7,
    }}/>}
  </>;
}
