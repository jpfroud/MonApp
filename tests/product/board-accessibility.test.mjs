import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectBoardAccessibility } from '../../src/board-accessibility.ts';

const item = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, w: 200, h: 100, ...fields });
const note = (id, x = 0, fields = {}) => item(id, 'sticky', { x, text: id, fill: '#fff', textColor: '#777', ...fields });
const findings = report => report.findings.map(({ kind, objectId }) => [kind, objectId]);

test('image descriptions and meaningful frame titles are independent of measured text', () => {
  const objects = [
    item('blank-image', 'image'),
    item('explicitly-missing', 'image', { imageAlt: null, x: 600 }),
    item('decorative', 'image', { imageAlt: '', x: 1200 }),
    item('with-description', 'image', { imageAlt: 'Un dessin', x: 1800 }),
    item('without-title', 'frame', { x: 2400 }),
    item('invisible-title', 'frame', { text: ' \u200b\ufeff\n ', x: 3000 }),
    item('titled', 'frame', { text: 'Étapes du projet', x: 3600 }),
  ];
  const report = inspectBoardAccessibility(objects, 'mist', 'dots');
  assert.deepEqual(findings(report), [
    ['frame-title', 'without-title'], ['frame-title', 'invisible-title'],
    ['image-alt', 'blank-image'], ['image-alt', 'explicitly-missing'],
  ]);
  assert.equal(report.objects, 7);
  assert.equal(report.measuredText, 0);
  assert.equal(report.unmeasuredText, 1);
});

test('contrast is compared before rounding and uses the nominal WCAG sizes and weight', () => {
  const report = inspectBoardAccessibility([
    note('limit-below'), // #777777 on #fff is ~4.478:1, below 4.5:1.
    note('limit-above', 600, { textColor: '#767676' }),
    note('normal-size', 1200, { fontSize: 23.99 }),
    note('large-regular', 1800, { fontSize: 24 }),
    note('below-bold-size', 2400, { fontSize: 18.6, fontWeight: 'bold' }),
    note('large-bold', 3000, { fontSize: 56 / 3, fontWeight: 'bold' }),
    note('large-weak', 3600, { fontSize: 24, textColor: '#aaa' }),
    note('same-color', 4200, { textColor: '#FFFFFF' }),
  ], 'night', 'lines');
  assert.deepEqual(findings(report), ['limit-below', 'normal-size', 'below-bold-size', 'large-weak', 'same-color']
    .map(id => ['text-contrast', id]));
  assert.ok(report.findings[0].ratio > 4.47 && report.findings[0].ratio < 4.49);
  assert.equal(report.findings[0].threshold, 4.5);
  assert.equal(report.findings[3].threshold, 3);
  assert.equal(report.findings[4].ratio, 1);
  assert.equal(report.measuredText, 8);
  assert.equal(report.unmeasuredText, 0);
});

test('board ink overrides missing color only, and surface text over a grid stays unmeasured', () => {
  const objects = [
    item('inherited', 'text', { text: 'Texte' }),
    item('dark', 'text', { x: 600, text: 'Texte', color: '#171b23', fill: '#fff' }),
    item('inherited-title', 'frame', { x: 1200, text: 'Titre' }),
    item('dark-title', 'frame', { x: 1800, text: 'Titre', textColor: '#171b23' }),
  ];
  const report = inspectBoardAccessibility(objects, 'night', 'none');
  assert.equal(report.measuredText, 4);
  assert.deepEqual(findings(report), [['text-contrast', 'dark-title'], ['text-contrast', 'dark']]);
  assert.ok(report.findings.every(finding => finding.ratio === 1));
  const grid = inspectBoardAccessibility(objects, 'night', 'dots');
  assert.equal(grid.measuredText, 0);
  assert.equal(grid.unmeasuredText, 4);
});

test('the index respects paint order, overlay lines, alpha and ambiguous CSS colors', () => {
  const report = inspectBoardAccessibility([
    note('above-frame'),
    item('frame-below', 'frame', { layer: 999 }),
    note('covered', 600), item('image-above', 'image', { x: 600, layer: 1, imageAlt: '' }),
    note('crossed', 1200),
    item('line', 'line', { x: 1200, y: 40, layer: 1, w: 200, h: 0, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] }),
    note('half-opacity', 1800, { opacity: 0.5 }),
    note('transparent-fill', 2400, { fill: '#fff9' }),
    note('unsupported-color', 3000, { textColor: 'rgb(100, 100, 100)' }),
    item('text-under-image', 'text', { x: 3600, text: 'Texte', color: '#fff', layer: 1 }),
    item('image-below', 'image', { x: 3600, imageAlt: 'Illustration' }),
    item('empty-geometry', 'rect', { x: 4200, text: 'Texte', w: 0, h: 0 }),
    item('linked-placeholder', 'rect', { x: 4800, text: 'Copie liée', fill: '#e6e2f2', stroke: '#7157a6' }),
    item('linked-placeholder-en', 'rect', { x: 4800, y: 2_000_000, text: 'Linked copy', fill: '#e6e2f2', stroke: '#7157a6' }),
    item('ellipse-label', 'ellipse', { x: 5400, shape: 'ellipse', w: 220, h: 200, text: 'Ellipse', fill: '#fff', textColor: '#777' }),
  ], 'white', 'none');
  assert.deepEqual(findings(report), [
    ['frame-title', 'frame-below'], ['text-contrast', 'above-frame'], ['text-contrast', 'ellipse-label'],
  ]);
  assert.equal(report.measuredText, 2);
  assert.equal(report.unmeasuredText, 9);
});

test('the on-demand index covers a sparse 5,000-object scene and gives up safely on a dense location', () => {
  const sparse = Array.from({ length: 5000 }, (_, index) =>
    note(`sparse-${index}`, (index % 100) * 280, { y: Math.floor(index / 100) * 200, textColor: '#000000' }));
  sparse[4999].textColor = '#777';
  const scanned = inspectBoardAccessibility(sparse, 'white', 'none');
  assert.equal(scanned.objects, sparse.length);
  assert.equal(scanned.measuredText, sparse.length);
  assert.deepEqual(findings(scanned), [['text-contrast', 'sparse-4999']]);
  const dense = Array.from({ length: 256 }, (_, index) => note(`dense-${index}`));
  const ambiguous = inspectBoardAccessibility(dense, 'white', 'none');
  assert.equal(ambiguous.measuredText, 0);
  assert.equal(ambiguous.unmeasuredText, dense.length);
  assert.deepEqual(ambiguous.findings, []);
});
