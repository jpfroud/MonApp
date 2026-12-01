import { boardChartText, decodeBoardChart, type BoardChart } from '../server/board-chart.mjs';

type Source = { text?: string };
const decoded = new WeakMap<Source, BoardChart | null>();

export function readBoardChart(object: Source) {
  const existing = decoded.get(object);
  if (existing !== undefined) return existing;
  const chart = decodeBoardChart(object.text);
  decoded.set(object, chart);
  return chart;
}

export function chartSearchText(object: Source) {
  const chart = readBoardChart(object);
  return chart ? boardChartText(chart) : '';
}
