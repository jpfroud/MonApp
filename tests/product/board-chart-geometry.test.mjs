import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartSectorPath, layoutBoardChart } from '../../src/board-chart-geometry.ts';

const box = { x: 40, y: 60, w: 490, h: 300 };
const chart = (kind, values, title = 'Budget') => ({
  kind, title, series: 'Atelier', unit: '€', rows: values.map((value, i) => ({ label: `Poste ${i + 1}`, value })),
});

test('bars use the same zero baseline for negative and positive values', () => {
  const geometry = layoutBoardChart(chart('bar', [-30, 15]), box);
  const zero = geometry.texts.find(label => label.text === '0').y - 4;
  assert.equal(geometry.rects[0].y, zero);
  assert.equal(geometry.rects[1].y + geometry.rects[1].h, zero);
  assert.ok(geometry.rects[0].h >= 2 * geometry.rects[1].h - 1e-10);
  assert.deepEqual(geometry.dots, []);
});

test('line geometry centers a single point and keeps extreme and tiny ticks finite', () => {
  const isolated = layoutBoardChart(chart('line', [0.000001]), box);
  assert.equal(isolated.dots.length, 1);
  assert.ok(isolated.strokes.every(line => line.points[0].y === line.points[1].y));
  const across = layoutBoardChart(chart('line', [-1_000_000_000, 0, 1_000_000_000]), box);
  const path = across.strokes.at(-1).points;
  assert.equal(path.length, 3);
  assert.ok(path.every(point => Number.isFinite(point.y) && point.y >= box.y && point.y <= box.y + box.h));
  assert.ok(path[0].y > path[1].y && path[1].y > path[2].y);
  assert.ok(isolated.texts.some(label => label.text === '0,000001'));
});

test('full pie is a closed circle and null totals expose an empty state', () => {
  const geometry = layoutBoardChart(chart('pie', [0, 10, 0]), box);
  assert.equal(geometry.sectors.length, 1);
  const path = chartSectorPath(geometry.sectors[0]);
  assert.equal((path.match(/ A /g) ?? []).length, 2);
  assert.match(path, /^M .* Z$/u);
  assert.ok(geometry.texts.some(label => label.text === 'Poste 2'));
  const zero = layoutBoardChart(chart('pie', [0, 0]), box);
  assert.deepEqual(zero.sectors, []);
  assert.ok(zero.texts.some(label => label.text === 'Aucune valeur positive'));
  assert.ok(layoutBoardChart(chart('bar', []), box).texts.some(label => label.text === 'Aucune donnée'));
});

test('zeros do not hide the division between positive sectors and a full chart has distinct colors', () => {
  const sparse = layoutBoardChart(chart('pie', [3, 0, 0, 0, 0, 0, 0, 0, 7]), box);
  assert.equal(new Set(sparse.sectors.map(sector => sector.color)).size, 2);
  const full = layoutBoardChart(chart('pie', Array(23).fill(1)), box);
  assert.ok(full.sectors.every(sector => sector.end > sector.start && /^#[a-f\d]{6}$/iu.test(sector.color)));
  assert.equal(new Set(full.sectors.map(sector => sector.color)).size, 23);
});

test('small previews limit labels and never project invalid markers', () => {
  const geometry = layoutBoardChart(chart('bar', Array.from({ length: 23 }, (_, index) => index), 'A'.repeat(160)), box);
  assert.equal(geometry.rects.length, 22);
  assert.ok(geometry.texts.filter(label => label.text.startsWith('Poste')).length < 23);
  assert.match(geometry.texts[0].text, /…$/u);
  assert.deepEqual(layoutBoardChart(chart('pie', [1, 2]), { ...box, h: 0 }).sectors, []);
});

test('zero has no bar and narrow layouts never clip a signed axis label', () => {
  const geometry = layoutBoardChart(chart('bar', [0, 0.000001, -1_000_000_000]), { ...box, w: 98 });
  assert.equal(geometry.rects.length, 2);
  assert.ok(geometry.rects.every(bar => bar.h > 0));
  for (const label of geometry.texts.filter(item => item.align === 'right')) {
    assert.ok(label.x - 6 * label.text.length >= box.x);
  }
});
