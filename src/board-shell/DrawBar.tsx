import { Brush, Eraser, Highlighter, PenLine, Redo2, Settings, Undo2 } from 'lucide-react';
import { useCallback, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { brushWidth, defaultBrushPresets, resolveBrushPreset, type BrushPreset, type BrushTool } from '../brush-settings';
import { useSpaceColors } from '../SpaceColors';
import { colorInput, inkSwatches } from '../canvas-object-style';
import { eraserSizes, type EraserSettings } from '../drawing/eraser-settings';
import type { DrawingTool } from '../drawing/use-drawing-tools';
import BarButton from './BarButton';
import Popover from './Popover';
import './draw-bar.css';
import { locale, t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

type Settings = 'width' | 'color' | 'options' | 'eraser';

const widthFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const drawingTools: { id: DrawingTool; label: string; icon: ReactNode }[] = [
  { id: 'pen', label: t('Crayon'), icon: <PenLine size={19} aria-hidden="true"/> },
  { id: 'marker', label: t('Marqueur'), icon: <Brush size={19} aria-hidden="true"/> },
  { id: 'highlight', label: t('Surligneur'), icon: <Highlighter size={19} aria-hidden="true"/> },
  { id: 'eraser', label: t('Gomme'), icon: <Eraser size={19} aria-hidden="true"/> },
];

/** Barre du mode dessin : elle remplace les autres barres tant que l’on dessine. */
export default function DrawBar({ tool, choose, pens, erases = true, brush, change, eraser, changeEraser, assisted, history, done }: {
  tool: DrawingTool;
  choose: (tool: DrawingTool) => void;
  /** Faux lorsque l’animation du tableau a retiré le dessin : seule la gomme reste. */
  pens: boolean;
  /** Faux pendant le mode privé : un dessin privé se retire en entier, avec Supprimer. */
  erases?: boolean;
  brush: BrushPreset;
  change: (preset: BrushPreset) => void;
  eraser: EraserSettings;
  changeEraser: (settings: EraserSettings) => void;
  assisted?: { active: boolean; toggle: () => void };
  history: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; awaited?: boolean };
  done: () => void;
}) {
  const widthId = useId();
  const [open, setOpen] = useState<{ settings: Settings; anchor: HTMLButtonElement }>();
  const close = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) open?.anchor.focus({ preventScroll: true });
    setOpen(undefined);
  }, [open]);
  const brushTool: BrushTool = tool === 'eraser' ? 'pen' : tool;
  const { strokeWidth, color, opacity } = resolveBrushPreset(brushTool, brush);
  const spaceColors = useSpaceColors(open?.settings === 'color');
  const widthText = `${widthFormat.format(strokeWidth)} px`;
  const settings = (id: Settings, label: string, icon: ReactNode) => <BarButton label={label} icon={icon} popup="dialog"
    expanded={open?.settings === id} onClick={event => setOpen(open?.settings === id ? undefined : { settings: id, anchor: event.currentTarget })}/>;

  return <div className="board-bar draw-bar" role="toolbar" aria-label={t('Outils de dessin')}>
    <BarButton label={t('Annuler (Ctrl+Z)')} icon={<Undo2 size={19} aria-hidden="true"/>} disabled={!history.canUndo} awaited={history.awaited} onClick={history.undo}/>
    <BarButton label={t('Rétablir (Ctrl+Maj+Z)')} icon={<Redo2 size={19} aria-hidden="true"/>} disabled={!history.canRedo} awaited={history.awaited} onClick={history.redo}/>
    <span className="board-bar__divider draw-bar__break"/>
    {drawingTools.filter(({ id }) => id === 'eraser' ? erases : pens).map(({ id, label, icon }) =>
      <BarButton key={id} label={label} icon={icon} active={tool === id} onClick={() => choose(id)}/>)}
    {tool !== 'eraser' && <>
      <span className="board-bar__divider"/>
      {settings('width', t('Épaisseur : {widthText}', { widthText }), <span className="draw-bar__width" aria-hidden="true">
        <i style={{ height: Math.max(1.5, Math.min(16, strokeWidth)) }}/></span>)}
      {settings('color', t('Couleur du tracé'), <span className="draw-bar__color" style={{ backgroundColor: color, opacity }} aria-hidden="true"/>)}
      {assisted && (tool === 'pen' || tool === 'marker') && settings('options', t('Réglages du dessin'), <Settings size={19} aria-hidden="true"/>)}
    </>}
    {tool === 'eraser' && <>
      <span className="board-bar__divider"/>
      {settings('eraser', t('Réglages de la gomme : {size}', { size: pens && eraser.mode === 'touch' ? eraserSizes.find(({ size }) => size === eraser.size)?.label.toLowerCase() ?? '' : t('trait entier') }),
        <Settings size={19} aria-hidden="true"/>)}
    </>}
    <span className="board-bar__divider draw-bar__end"/>
    <button type="button" className="button button-primary draw-bar__done" aria-label={t('Terminer le dessin')} onClick={done}><span>{rich('Terminer<span> le dessin</span>', { span: text => <span className="draw-bar__long">{text}</span> })}</span></button>

    {open?.settings === 'width' && <Popover anchor={open.anchor} label={t('Épaisseur du tracé')} className="draw-popover" close={close}>
      <div className="draw-popover__heading"><label htmlFor={widthId}>{t('Épaisseur')}</label><output htmlFor={widthId}>{widthText}</output></div>
      <input id={widthId} type="range" {...brushWidth} value={strokeWidth} aria-valuetext={widthText}
        onChange={event => change({ ...brush, strokeWidth: event.currentTarget.valueAsNumber })}/>
      <div className="draw-popover__sample" aria-hidden="true"><span style={{ height: strokeWidth, backgroundColor: color, opacity }}/></div>
    </Popover>}
    {open?.settings === 'color' && <Popover anchor={open.anchor} label={t('Couleur du tracé')} className="draw-popover" close={close}>
      <div className="swatch-grid">
        {inkSwatches.map(({ value, label }) => <button key={value} type="button" aria-label={label} title={label} aria-pressed={color === value}
          className={`swatch${color === value ? ' is-active' : ''}`} style={{ '--swatch': value } as CSSProperties}
          onClick={() => { change({ ...brush, color: value }); close(true); }}/>)}
      </div>
      {spaceColors.length > 0 && <div role="group" aria-label={t('Couleurs de l’espace')}>
        <strong className="draw-popover__space">{t('Couleurs de l’espace')}</strong>
        <div className="swatch-grid">
          {spaceColors.map(value => <button key={value} type="button" aria-label={t('Couleur de l’espace {value}', { value })} title={value} aria-pressed={color === value}
            className={`swatch${color === value ? ' is-active' : ''}`} style={{ '--swatch': value } as CSSProperties}
            onClick={() => { change({ ...brush, color: value }); close(true); }}/>)}
        </div>
      </div>}
      <label className="draw-popover__custom">{t('Autre couleur')}
        <input type="color" value={colorInput(color, '#33404b')} onChange={event => change({ ...brush, color: event.currentTarget.value })}/>
      </label>
    </Popover>}
    {open?.settings === 'eraser' && <Popover anchor={open.anchor} label={t('Réglages de la gomme')} className="draw-popover" close={close}>
      <div className="draw-popover__modes" role="group" aria-label={t('Ce que la gomme efface')}>
        <button type="button" className="button button-secondary" aria-pressed={pens && eraser.mode === 'touch'} disabled={!pens}
          onClick={() => changeEraser({ ...eraser, mode: 'touch' })}>{t('Par touches')}</button>
        <button type="button" className="button button-secondary" aria-pressed={!pens || eraser.mode === 'stroke'}
          onClick={() => changeEraser({ ...eraser, mode: 'stroke' })}>{t('Trait entier')}</button>
      </div>
      <div className="draw-popover__sizes" role="group" aria-label={t('Épaisseur de la gomme')}>
        {eraserSizes.map(({ size, label }) => <button key={size} type="button" className="draw-popover__size" aria-label={label} title={label}
          aria-pressed={eraser.size === size} onClick={() => changeEraser({ ...eraser, size })}><i style={{ width: size, height: size }} aria-hidden="true"/></button>)}
      </div>
    </Popover>}
    {open?.settings === 'options' && assisted && <Popover anchor={open.anchor} label={t('Réglages du dessin')} className="draw-popover" close={close}>
      <label className="checkbox-field"><input type="checkbox" checked={assisted.active} onChange={assisted.toggle}/>{t('Convertir les tracés réguliers en formes')}</label>
      <button type="button" className="button button-secondary" onClick={() => change({ ...defaultBrushPresets[brushTool] })}>{t('Rétablir les réglages d’origine')}</button>
    </Popover>}
  </div>;
}
