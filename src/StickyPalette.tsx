import { ChevronDown, Circle, RectangleHorizontal, Square } from 'lucide-react';
import { useCallback, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { boardColorSwatches, extendedBoardColorSwatches } from './SelectionColorSwatches';
import { useAccountColorPalette } from './AccountColorPalette';
import { useSpaceColors } from './SpaceColors';
import { defaultStickyDimensions, stickySize, type StickyFormat } from './sticky-appearance';
import type { StickyGeometry } from './model';
import ToolPanel from './board-shell/ToolPanel';
import { navigateChoiceGrid } from './board-shell/grid-navigation';
import { usePlacementDrag, type PlaceChoice } from './use-placement-drag';
import './sticky-palette.css';
import { t } from './i18n/text.ts';

const formats = [
  { id: 'square', label: t('Carré'), Icon: Square },
  { id: 'rectangle', label: t('Rectangle'), Icon: RectangleHorizontal },
  { id: 'round', label: t('Rond'), Icon: Circle },
] as const;

// Chauds, frais, tendres puis neutres : une ligne par famille.
const mainColors = ['#fff1a5', '#ffc89b', '#e3dc9b', '#bde4ae', '#9eddd7', '#cbdcfa', '#d8d2fc', '#f5c8d3', '#f6a99d', '#ffffff', '#c9d3e1', '#33404b'];
const swatches = [...boardColorSwatches, ...extendedBoardColorSwatches];
const mainSwatches = mainColors.flatMap(color => swatches.filter(({ value }) => value === color));
const extraSwatches = swatches.filter(({ value }) => !mainColors.includes(value));

export type StickyChoice = StickyGeometry & { color: string };

export default function StickyPalette({ controls, initialSize, geometry, place, close, visitorEpoch, roundNotes, suspended, footer }: {
  visitorEpoch?: symbol;
  roundNotes: boolean;
  suspended?: boolean;
  controls: HTMLElement;
  initialSize?: () => StickyGeometry | undefined;
  geometry: Ref<StickyGeometry>;
  place: PlaceChoice<StickyChoice>;
  close: () => void;
  footer?: ReactNode;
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
  const moreButton = useRef<HTMLButtonElement>(null);
  const firstExtra = useRef<HTMLButtonElement>(null);
  const moreId = useId();
  const [more, setMore] = useState(false);
  const roundButton = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (button === document.activeElement) firstColor.current?.focus({ preventScroll: true });
    };
  }, []);
  const { preview, handlers } = usePlacementDrag(place, {
    epoch: visitorEpoch, suspended, allowed: choice => roundNotes || choice.shape !== 'ellipse',
  });
  const { palette } = useAccountColorPalette(!visitorEpoch && !suspended);
  const spaceColors = useSpaceColors(!suspended);

  useLayoutEffect(() => {
    if (controls.contains(document.activeElement) || document.activeElement instanceof HTMLCanvasElement) {
      firstColor.current?.focus({ preventScroll: true });
    }
  }, [controls, visitorEpoch]);

  useLayoutEffect(() => {
    setMore(false);
  }, [visitorEpoch]);

  useLayoutEffect(() => {
    if (suspended) setMore(false);
    else if (more) firstExtra.current?.focus();
  }, [suspended, more]);

  function closeMore() {
    setMore(false);
    moreButton.current?.focus({ preventScroll: true });
  }

  const colorButton = (value: string, name: string, ref?: Ref<HTMLButtonElement>) =>
    <button key={value} type="button" ref={ref} aria-label={t('Post-it {name}', { name })} title={name} {...handlers({ color: value, ...dimensions })}>
      <span style={{ backgroundColor: value }}/>
    </button>;

  if (suspended) return null;
  return <>
    {createPortal(<ToolPanel title={t('Post-it')} label={t('Créer un post-it')} className="sticky-palette" closeLabel={t('Quitter l’outil Post-it')} close={close}
      hint={t('Notez vos idées, puis rangez-les par forme ou par couleur.')}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !more) return;
        event.preventDefault();
        event.stopPropagation();
        closeMore();
      }}>
      <div className="tool-panel__tabs" role="group" aria-label={t('Format du post-it')}>
        {formats.filter(({ id }) => roundNotes || id !== 'round').map(({ id, label, Icon }) => <button key={id} type="button" aria-label={label}
          ref={id === 'round' ? roundButton : undefined} aria-pressed={format === id}
          onClick={() => setFormat(id)}><Icon aria-hidden="true" size={18}/><span aria-hidden="true">{label}</span></button>)}
      </div>
      <div className="tool-panel__body">
        <div className="sticky-palette-colors" data-format={format} onKeyDown={navigateChoiceGrid}>
          {mainSwatches.map(({ value, label }, index) => colorButton(value, label, index === 0 ? firstColor : undefined))}
        </div>
        {spaceColors.length > 0 && <div className="sticky-palette-personal" role="group" aria-label={t('Couleurs de l’espace')}>
          <strong>{t('Couleurs de l’espace')}</strong>
          <div className="sticky-palette-colors sticky-palette-colors--small" data-format={format} onKeyDown={navigateChoiceGrid}>
            {spaceColors.map(value => colorButton(value, value))}
          </div>
        </div>}
        {palette && palette.colors.length > 0 && <div className="sticky-palette-personal" role="group" aria-label={t('Mes couleurs')}>
          <strong>{t('Mes couleurs')}</strong>
          <div className="sticky-palette-colors sticky-palette-colors--small" data-format={format} onKeyDown={navigateChoiceGrid}>
            {palette.colors.map(value => colorButton(value, value))}
          </div>
        </div>}
        <button ref={moreButton} type="button" className="tool-panel__disclosure" aria-expanded={more}
          aria-controls={more ? moreId : undefined} onClick={() => more ? closeMore() : setMore(true)}>
          {t('Plus de couleurs')}{' '}<ChevronDown aria-hidden="true" size={14}/>
        </button>
        {more && <div id={moreId} className="sticky-palette-colors sticky-palette-colors--small" data-format={format}
          role="group" aria-label={t('Couleurs supplémentaires')} onKeyDown={navigateChoiceGrid}>
          {extraSwatches.map(({ value, label }, index) => colorButton(value, label, index === 0 ? firstExtra : undefined))}
        </div>}
        {footer}
      </div>
    </ToolPanel>, controls)}
    {preview && <div className="placement-preview sticky-palette-preview" aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
      backgroundColor: preview.choice.color, borderRadius: preview.choice.shape === 'ellipse' ? '50%' : 7,
    }}/>}
  </>;
}
