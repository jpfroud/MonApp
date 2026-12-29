import type { BoardChart } from '../server/board-chart.mjs';
import { language, locale, t } from './i18n/text.ts';

type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type Text = Point & { text: string; size: number; color: string; align?: 'left' | 'center' | 'right'; weight?: number };
type Rect = Box & { color: string };
type Stroke = { points: Point[]; color: string; width: number };
type Dot = Point & { r: number; color: string };
export type ChartSector = Dot & { start: number; end: number };

export const chartStyle = {
  paper: '#ffffff', border: '#bacadc', ink: '#152437', muted: '#455c72', grid: '#e1e9f0', axis: '#8498aa', accent: '#0e7770', radius: 10,
};
const palette = ['#0e7770', '#6243b3', '#bd6028', '#21679f', '#a13c77', '#5b761d', '#b04745', '#19728d',
  '#794b29', '#4b5899', '#08694c', '#ac6320', '#8d3960', '#466ca1', '#5c4b8c', '#705b0e',
  '#a24627', '#267658', '#5a677b', '#7a449f', '#356d3c', '#a23745', '#00677e'];
const fullTurn = Math.PI * 2;
const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 });
const compactFormat = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });

function clippedLabel(value: string, width: number, size: number) {
  const line = value.replace(/\s+/gu, ' ');
  const count = Math.max(1, Math.floor(width / (size * 0.68)));
  if (line.length <= count) return line;
  return line.slice(0, Math.max(0, count - 1)).replace(/[\uD800-\uDBFF]$/u, '') + '…';
}

function scale(values: number[]): { bottom: number; top: number; ticks: number[] } {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  if (low === high) return { bottom: 0, top: 1, ticks: [0, .25, .5, .75, 1] };
  const rough = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 2.5, 5, 10].find(part => part * power >= rough) ?? 10);
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return { bottom: first * step, top: last * step,
    ticks: Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step) };
}

export function chartSectorPath(sector: ChartSector) {
  const n = (value: number) => Number(value.toFixed(4));
  const at = (angle: number) => `${n(sector.x + Math.cos(angle) * sector.r)} ${n(sector.y + Math.sin(angle) * sector.r)}`;
  const radius = n(sector.r);
  const turn = sector.end - sector.start;
  const start = at(sector.start);
  if (turn >= fullTurn - 1e-10) {
    return `M ${start} A ${radius} ${radius} 0 1 1 ${at(sector.start + Math.PI)} A ${radius} ${radius} 0 1 1 ${start} Z`;
  }
  return `M ${n(sector.x)} ${n(sector.y)} L ${start} A ${radius} ${radius} 0 ${turn > Math.PI ? 1 : 0} 1 ${at(sector.end)} Z`;
}

export function layoutBoardChart(chart: BoardChart, bounds: Box) {
  const texts: Text[] = [];
  const rects: Rect[] = [];
  const strokes: Stroke[] = [];
  const dots: Dot[] = [];
  const sectors: ChartSector[] = [];
  const result = { texts, rects, strokes, dots, sectors };
  const { w, h } = bounds;
  if (![bounds.x, bounds.y, w, h].every(Number.isFinite) || w < 36 || h < 28) return result;
  const { ink, muted, grid, axis, accent } = chartStyle;
  const margin = Math.min(20, w / 10);
  const left = bounds.x + margin;
  const top = bounds.y + 12;
  const right = bounds.x + w - margin;
  texts.push({ x: left, y: top + 16, text: clippedLabel(chart.title.trim() || t('Graphique'), right - left, 17), size: 17, color: ink, weight: 700 });
  const subtitle = [chart.series.trim(), chart.unit.trim()].filter(Boolean).join(' · ');
  if (subtitle && h >= 57) texts.push({ x: left, y: top + 36, text: clippedLabel(subtitle, right - left, 11), size: 11, color: muted });
  if (w < 98 || h < 104) return result;
  const plotTop = top + (subtitle ? 50 : 33);
  const plotBottom = bounds.y + h - 39;
  const height = plotBottom - plotTop;
  if (height < 24) return result;
  const pieTotal = chart.kind === 'pie' ? chart.rows.reduce((total, row) => total + row.value, 0) : 0;
  if (!chart.rows.length || (chart.kind === 'pie' && pieTotal === 0)) {
    texts.push({ x: (left + right) / 2, y: (plotTop + plotBottom) / 2, text: chart.rows.length ? t('Aucune valeur positive') : t('Aucune donnée'), size: 12, color: muted, align: 'center' });
    return result;
  }

  if (chart.kind === 'pie') {
    const legend = w >= 295;
    const pieWidth = (right - left) * (legend ? .55 : 1);
    const r = Math.min(pieWidth, height) / 2 - 4;
    const x = left + pieWidth / 2;
    const y = plotTop + height / 2;
    const visible = chart.rows.filter(row => row.value > 0).map((row, index) => ({ ...row, color: palette[index] }));
    let angle = -Math.PI / 2;
    visible.forEach((row, index) => {
      const end = index === visible.length - 1 ? -Math.PI / 2 + fullTurn : angle + fullTurn * row.value / pieTotal;
      if (end > angle) sectors.push({ x, y, r, start: angle, end, color: row.color });
      angle = end;
    });
    if (legend) {
      const start = left + pieWidth + 9;
      const rowCount = Math.min(7, Math.floor(height / 17));
      const shownCount = visible.length > rowCount ? rowCount - 1 : visible.length;
      for (let i = 0; i < shownCount; i++) {
        const row = visible[i];
        const lineY = plotTop + 15 + i * 17;
        rects.push({ x: start, y: lineY - 8, w: 8, h: 8, color: row.color });
        texts.push({ x: start + 13, y: lineY, text: clippedLabel(row.label, right - start - 13, 11), size: 11, color: muted });
      }
      if (visible.length > shownCount) texts.push({ x: start + 13, y: plotTop + 15 + shownCount * 17,
        text: `+ ${visible.length - shownCount}`, size: 11, color: muted });
    }
    return result;
  }

  const { bottom, top: ceiling, ticks } = scale(chart.rows.map(row => row.value));
  const labelWidth = (labels: string[]) => 6 * Math.max(...labels.map(label => label.length));
  const labelSpace = Math.min((right - left) * .43, right - left - 38);
  const exactLabels = ticks.map(tick => format.format(tick));
  const tickLabels = labelWidth(exactLabels) <= labelSpace ? exactLabels : ticks.map(tick => {
    if (tick !== 0 && Math.abs(tick) < .001) { const short = tick.toExponential(1); return language === 'fr' ? short.replace('.', ',') : short; }
    return compactFormat.format(tick);
  });
  const showTicks = labelWidth(tickLabels) <= labelSpace;
  const plotLeft = left + (showTicks ? labelWidth(tickLabels) + 11 : 5);
  const width = right - plotLeft;
  const positionY = (value: number) => plotTop + height * (ceiling - value) / (ceiling - bottom);
  for (const [index, tick] of ticks.entries()) {
    const y = positionY(tick);
    strokes.push({ points: [{ x: plotLeft, y }, { x: right, y }], color: tick === 0 ? axis : grid, width: tick === 0 ? 1.2 : 1 });
    if (showTicks) texts.push({ x: plotLeft - 7, y: y + 4, text: tickLabels[index], align: 'right', color: muted, size: 10 });
  }
  const slot = width / chart.rows.length;
  const barWidth = Math.max(1, Math.min(48, slot * .62));
  const labels = Math.max(1, Math.ceil(chart.rows.length / Math.max(1, Math.floor(width / 70))));
  const points = chart.rows.map((row, index) => {
    const x = plotLeft + (index + .5) * slot;
    const y = positionY(row.value);
    if (index % labels === 0) texts.push({ x, y: plotBottom + 22, text: clippedLabel(row.label, Math.min(110, slot * labels), 10), size: 10, color: muted, align: 'center' });
    if (chart.kind === 'bar') {
      const zero = positionY(0);
      if (y !== zero) rects.push({ x: x - barWidth / 2, y: Math.min(y, zero), w: barWidth, h: Math.abs(y - zero), color: accent });
    } else dots.push({ x, y, r: 3.2, color: accent });
    return { x, y };
  });
  if (chart.kind === 'line' && points.length > 1) strokes.push({ points, color: accent, width: 2.4 });
  return result;
}
