import { ArrowLeft, ArrowRight, Minus } from 'lucide-react';
import type { LineArrow, LinePattern, LineRoute } from '../model';
import { BarMenu } from './ObjectBar';

export const strokeWidths = [1, 2, 4, 8, 16];
const dashes: Record<LinePattern, string | undefined> = { solid: undefined, dashed: '6 4', dotted: '0.1 5' };

function StrokeIcon({ width = 2, pattern = 'solid', size = 20 }: { width?: number; pattern?: LinePattern; size?: number }) {
  return <svg width={size} height={20} viewBox={`0 0 ${size} 20`} fill="none" stroke="currentColor" strokeWidth={width} strokeDasharray={dashes[pattern]}
    strokeLinecap={pattern === 'dotted' ? 'round' : 'butt'} aria-hidden="true"><path d={`M2 10h${size - 4}`}/></svg>;
}

const WidthIcon = () => <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
  <path d="M2 3.5h14" strokeWidth={1.2}/><path d="M2 8h14" strokeWidth={2.4}/><path d="M2 13.6h14" strokeWidth={4}/>
</svg>;

/** Épaisseurs proposées ; une valeur libre reste sur le palier le plus proche. */
export function WidthControl({ id = 'stroke-width', label, value, none = false, widths = strokeWidths, busy, disabled, change }: {
  id?: string;
  label: string;
  value: number | null;
  /** Ajoute « Aucun ». */
  none?: boolean;
  widths?: readonly number[];
  busy?: boolean;
  disabled?: boolean;
  change: (width: number) => void;
}) {
  const nearest = value === null ? undefined : value === 0 && none ? 0
    : widths.reduce((best, width) => Math.abs(width - value) < Math.abs(best - value) ? width : best, widths[0]);
  return <BarMenu id={id} label={label} icon={<WidthIcon/>} busy={busy} disabled={disabled} className="object-bar__button--stroke"
    choices={[...(none ? [0] : []), ...widths].map(width => ({ label: width ? `${width} px` : 'Aucun contour', checked: width === nearest,
      icon: width ? <StrokeIcon width={Math.min(width, 12)} size={64}/> : undefined, run: () => { if (width !== value) change(width); } }))}/>;
}

const patternLabels: ReadonlyArray<[LinePattern, string]> = [['solid', 'Continu'], ['dashed', 'Tirets'], ['dotted', 'Pointillé']];

export function PatternControl({ id = 'line-pattern', label, value, busy, disabled, change }: {
  id?: string; label: string; value: LinePattern; busy?: boolean; disabled?: boolean; change: (pattern: LinePattern) => void;
}) {
  return <BarMenu id={id} label={label} icon={<StrokeIcon pattern={value} width={2.4}/>} busy={busy} disabled={disabled}
    choices={patternLabels.map(([pattern, name]) => ({ label: name, checked: pattern === value, icon: <StrokeIcon pattern={pattern} size={64}/>,
      run: () => { if (pattern !== value) change(pattern); } }))}/>;
}

const routes: Record<LineRoute, { label: string; path: string }> = {
  straight: { label: 'Direct', path: 'M3 15 15 3' },
  elbow: { label: 'À angle droit', path: 'M3 15V9h12V3' },
  curve: { label: 'Courbe', path: 'M3 15c0-9 12-3 12-12' },
};

const RouteIcon = ({ route }: { route: LineRoute }) => <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor"
  strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={routes[route].path}/></svg>;

export function RouteControl({ value, busy, disabled, change }: { value: LineRoute; busy?: boolean; disabled?: boolean; change: (route: LineRoute) => void }) {
  return <BarMenu id="line-route" label="Trajet" inline icon={<RouteIcon route={value}/>} busy={busy} disabled={disabled}
    choices={(['straight', 'elbow', 'curve'] as const).map(route => ({ label: routes[route].label, checked: route === value, icon: <RouteIcon route={route}/>,
      run: () => { if (route !== value) change(route); } }))}/>;
}

export function EndControl({ end, value, busy, disabled, change }: {
  end: 'start' | 'finish'; value: LineArrow; busy?: boolean; disabled?: boolean; change: (arrow: LineArrow) => void;
}) {
  const start = end === 'start';
  const Arrow = start ? ArrowLeft : ArrowRight;
  const icon = (arrow: LineArrow) => arrow === 'arrow' ? <Arrow size={18} aria-hidden="true"/> : <Minus size={18} aria-hidden="true"/>;
  return <BarMenu id={`line-${end}`} label={start ? 'Départ du trait' : 'Arrivée du trait'} inline icon={icon(value)} busy={busy} disabled={disabled}
    choices={([['none', 'Sans flèche'], ['arrow', 'Flèche']] as const).map(([arrow, label]) => ({ label, checked: arrow === value, icon: icon(arrow),
      run: () => { if (arrow !== value) change(arrow); } }))}/>;
}
