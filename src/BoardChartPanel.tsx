import type { ComponentProps } from 'react';
import { decodeBoardChart } from '../server/board-chart.mjs';
import { chartSectorPath, chartStyle, layoutBoardChart } from './board-chart-geometry';
import BoardChartEditor from './BoardChartEditor';
import { t } from './i18n/text.ts';

export { ChartFromGrid } from './BoardChartEditor';

function ChartPreview({ text }: { text: string }) {
  const chart = decodeBoardChart(text);
  if (!chart) return null;
  const width = 530;
  const height = 282;
  const preview = layoutBoardChart(chart, { x: 0, y: 0, w: width, h: height });
  return <svg role="img" aria-label={chart.title.trim() ? t('Aperçu du graphique {title}', { title: chart.title.trim() }) : t('Aperçu du graphique')} className="board-chart-preview"
    viewBox={`0 0 ${width} ${height}`} fontFamily="system-ui, sans-serif" style={{ display: 'block', width: '100%', maxHeight: 320 }}>
    <rect x="0.5" y="0.5" width={width - 1} height={height - 1} rx={chartStyle.radius} fill={chartStyle.paper} stroke={chartStyle.border}/>
    {preview.strokes.map((item, i) => <polyline key={`stroke-${i}`} fill="none" strokeWidth={item.width} stroke={item.color}
      strokeLinejoin="round" points={item.points.map(point => `${point.x},${point.y}`).join(' ')}/>)}
    {preview.rects.map((item, i) => <rect key={`rect-${i}`} x={item.x} y={item.y} width={item.w} height={item.h} fill={item.color}/>)}
    {preview.sectors.map((item, i) => <path key={`sector-${i}`} d={chartSectorPath(item)} fill={item.color}/>)}
    {preview.dots.map((item, i) => <circle key={`dot-${i}`} cx={item.x} cy={item.y} r={item.r} fill={item.color}/>)}
    {preview.texts.map((item, i) => <text key={`text-${i}`} x={item.x} y={item.y} fill={item.color} fontWeight={item.weight} fontSize={item.size}
      textAnchor={item.align === 'center' ? 'middle' : item.align === 'right' ? 'end' : 'start'}>{item.text}</text>)}
  </svg>;
}

export default function BoardChartPanel(props: Omit<ComponentProps<typeof BoardChartEditor>, 'renderPreview'>) {
  return <BoardChartEditor {...props} renderPreview={text => <ChartPreview text={text}/>}/>;
}
