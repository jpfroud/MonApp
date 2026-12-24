import type { LineRoute, Point } from '../model';
import { bendChoices } from '../line-bend';
import { dashLabels, endLabels, plainDashes, plainEnds, type DashChoice, type LineEndChoice } from './line-choices';
import { BarMenu } from './ObjectBar';
import { t, tc } from '../i18n/text.ts';

export const strokeWidths = [1, 2, 4, 8, 16];
const dashes: Record<DashChoice, string | undefined> = { solid: undefined, dashed: '6 4', spaced: '6 9', dotted: '0.1 5' };

function StrokeIcon({ width = 2, pattern = 'solid', size = 20 }: { width?: number; pattern?: DashChoice; size?: number }) {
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
    choices={[...(none ? [0] : []), ...widths].map(width => ({ label: width ? t('{width} px', { width }) : t('Aucun contour'), checked: width === nearest,
      icon: width ? <StrokeIcon width={Math.min(width, 12)} size={64}/> : undefined, run: () => { if (width !== value) change(width); } }))}/>;
}

export function PatternControl<Choice extends DashChoice>({ id = 'line-pattern', label, value, choices, busy, disabled, change }: {
  id?: string; label: string; value: Choice; choices?: readonly Choice[]; busy?: boolean; disabled?: boolean; change: (pattern: Choice) => void;
}) {
  return <BarMenu id={id} label={label} icon={<StrokeIcon pattern={value} width={2.4}/>} busy={busy} disabled={disabled}
    choices={(choices ?? plainDashes as readonly Choice[]).map(pattern => ({ label: dashLabels[pattern], checked: pattern === value, icon: <StrokeIcon pattern={pattern} size={64}/>,
      run: () => { if (pattern !== value) change(pattern); } }))}/>;
}

const routes: Record<LineRoute, { label: string; path: string }> = {
  straight: { label: tc('trajet', 'Direct'), path: 'M3 15 15 3' },
  elbow: { label: t('À angle droit'), path: 'M3 15V9h12V3' },
  curve: { label: t('Courbe'), path: 'M3 15c0-9 12-3 12-12' },
};

const RouteIcon = ({ route }: { route: LineRoute }) => <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor"
  strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={routes[route].path}/></svg>;

export function RouteControl({ value, busy, disabled, change }: { value: LineRoute; busy?: boolean; disabled?: boolean; change: (route: LineRoute) => void }) {
  return <BarMenu id="line-route" label={t('Trajet')} inline icon={<RouteIcon route={value}/>} busy={busy} disabled={disabled}
    choices={(['straight', 'elbow', 'curve'] as const).map(route => ({ label: routes[route].label, checked: route === value, icon: <RouteIcon route={route}/>,
      run: () => { if (route !== value) change(route); } }))}/>;
}

const labelPlaces = [{ label: t('Près du départ'), position: 0.2 }, { label: t('Au milieu'), position: null }, { label: t('Près de l’arrivée'), position: 0.8 }] as const;

const LabelPlaceIcon = ({ position }: { position: number | null }) => <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
  <path d="M1 9h16" strokeWidth={1.6} strokeLinecap="round"/><rect x={1 + (position ?? 0.5) * 9} y={5.5} width={7} height={7} rx={1.5} fill="currentColor" stroke="none"/>
</svg>;

/** Même réglage que le libellé glissé le long du trait, sans glisser. */
export function LabelPlaceControl({ value, busy, change }: { value: number | undefined; busy?: boolean; change: (position: number | null) => void }) {
  const current = value ?? null;
  return <BarMenu id="label-place" label={t('Place du libellé')} inline icon={<LabelPlaceIcon position={current}/>} busy={busy}
    choices={labelPlaces.map(({ label, position }) => ({ label, checked: position === current, icon: <LabelPlaceIcon position={position}/>,
      run: () => { if (position !== current) change(position); } }))}/>;
}

const endPaths: Partial<Record<LineEndChoice, { path: string; filled?: boolean; stop: number }>> = {
  arrow: { path: 'm10.5 5 4.5 4-4.5 4', stop: 15 }, triangle: { path: 'M9 5.2 16 9l-7 3.8z', filled: true, stop: 9 },
  'open-triangle': { path: 'M9 5.2 16 9l-7 3.8z', stop: 9 }, circle: { path: 'M10 9a3 3 0 1 0 6 0 3 3 0 1 0-6 0', filled: true, stop: 10 },
  diamond: { path: 'm8 9 4-3.2L16 9l-4 3.2z', filled: true, stop: 8 }, bar: { path: 'M15.5 4.5v9', stop: 15.5 },
};

function EndIcon({ end, choice }: { end: 'start' | 'finish'; choice: LineEndChoice }) {
  const tip = endPaths[choice];
  return <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <g transform={end === 'start' ? 'matrix(-1 0 0 1 18 0)' : undefined}><path d={`M2 9H${tip?.stop ?? 16}`}/>{tip && <path d={tip.path} fill={tip.filled ? 'currentColor' : undefined}/>}</g>
  </svg>;
}

export function EndControl({ end, value, choices = plainEnds, busy, disabled, change }: {
  end: 'start' | 'finish'; value: LineEndChoice; choices?: readonly LineEndChoice[]; busy?: boolean; disabled?: boolean; change: (choice: LineEndChoice) => void;
}) {
  return <BarMenu id={`line-${end}`} label={end === 'start' ? t('Départ du trait') : t('Arrivée du trait')} inline={choices.length < 4} icon={<EndIcon end={end} choice={value}/>}
    busy={busy} disabled={disabled} choices={choices.map(choice => ({ label: endLabels[choice], checked: choice === value, icon: <EndIcon end={end} choice={choice}/>,
      run: () => { if (choice !== value) change(choice); } }))}/>;
}

const BendIcon = ({ side }: { side: number }) => <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.8}
  strokeLinecap="round" aria-hidden="true"><path d={side ? `M2 9Q9 ${9 + side * 14} 16 9` : 'M2 14c9 0 5-10 14-10'}/></svg>;

/** Courbure d’une liaison courbe, sans glisser sa poignée ; aucune case n’est cochée après un glissement. */
export function BendControl({ value, busy, change }: { value: Point | null; busy?: boolean; change: (bend: Point | null) => void }) {
  const chosen = (bend: Point | null) => bend === value || bend?.x === value?.x && bend?.y === value?.y;
  return <BarMenu id="line-bend" label={t('Courbure')} inline icon={<BendIcon side={Math.sign(value?.y ?? 0)}/>} busy={busy}
    choices={bendChoices.map(({ label, bend }) => ({ label, checked: chosen(bend), icon: <BendIcon side={Math.sign(bend?.y ?? 0)}/>,
      run: () => { if (!chosen(bend)) change(bend); } }))}/>;
}
