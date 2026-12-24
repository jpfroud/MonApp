export type BoardChartKind = 'bar' | 'line' | 'pie';

export interface BoardChartRow {
  label: string;
  value: number;
}

export interface BoardChart {
  kind: BoardChartKind;
  title: string;
  series: string;
  unit: string;
  rows: BoardChartRow[];
}

export const boardChartLimits: Readonly<{ title: 160; series: 80; unit: 24; label: 80; rows: 23; encoded: 8192 }>;
export function blankBoardChart(): BoardChart;
export function encodeBoardChart(chart: BoardChart): string;
export function decodeBoardChart(value: unknown): BoardChart | null;
export function boardChartText(chart: BoardChart): string;
export function parseChartNumber(raw: string): number | null;
export function boardChartCsv(chart: BoardChart, headings?: { category?: string; value?: string }): string;
