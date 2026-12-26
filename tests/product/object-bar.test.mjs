import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { labelStylePatch, labelTextTarget } = await import('../../src/object-bar/label-target.ts');
const { richTextTarget, styledTextTarget } = await import('../../src/object-bar/text-target.ts');
const { countKinds, objectKind } = await import('../../src/object-kinds.ts');
const { colorColumns, colorGrid, gridColorName } = await import('../../src/color-grid.ts');
const { fittedTextHeight, plainCanvasBaseline, plainCanvasLines, plainLabelFormat, readRichCanvasTextLayout, textBoxHeight } = await import('../../src/board-rich-text-canvas.ts');
const { growText } = await import('../../src/text-resize.ts');
const { centersShapeLabel } = await import('../../src/shape-geometry.ts');
const { textStyle } = await import('../../src/canvas-object-style.ts');
hook.deregister();

const ink = { foreground: '#29263d', background: '#fff1a5', surface: '#ffffff' };
const label = (text, format = null, fields = {}) => ({
  object: { id: 'note', type: 'sticky', x: 0, y: 0, w: 160, h: 160, ...fields }, text, format, ink, lists: true, links: true, unavailable: false,
  report: () => {}, edit: async () => true,
});

test('a simple label keeps its style on the object until a passage carries the same setting', async () => {
  const updates = [];
  const edits = [];
  const source = { ...label('Atelier produit'), edit: async change => { edits.push(change('Atelier produit', null)); return true; } };
  const target = labelTextTarget(source, patch => updates.push(patch));
  assert.equal(target.value('bold'), false);
  target.apply({ bold: true });
  target.apply({ italic: true });
  target.apply({ color: '#d92d20' });
  assert.deepEqual(updates, [{ fontWeight: 'bold' }, { fontStyle: 'italic' }, { textColor: '#d92d20' }]);
  assert.deepEqual(edits, []);

  target.apply({ underline: true });
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].label.runs, [{ start: 0, end: 15, underline: true }]);

  const marked = { ...source, format: { version: 1, label: { basis: 'Atelier produit', runs: [{ start: 0, end: 7, bold: true }] } } };
  const passage = labelTextTarget(marked, patch => updates.push(patch));
  assert.equal(passage.value('bold'), 'mixed');
  passage.apply({ bold: false });
  assert.equal(updates.length, 3, 'the passage, not the object, carries bold from now on');
  assert.equal(edits.length, 2);
  assert.deepEqual(labelStylePatch({ bold: false, color: null, underline: true }), { fontWeight: 'normal', textColor: '#29263d' }, '« Automatique » s’écrit en clair');
});

test('restoring the original ink is a single write, even over colored passages', () => {
  const text = 'Atelier produit';
  const restore = (runs, fields) => {
    const updates = [], edits = [];
    const format = runs && { version: 1, label: { basis: text, runs } };
    labelTextTarget({ ...label(text, format, fields), edit: async change => { edits.push(change(text, format)); return true; } }, patch => updates.push(patch)).apply({ color: null });
    return { updates, edits };
  };
  const passage = [{ start: 0, end: 7, color: '#345678' }];
  // Écart ouvert, à trancher par le propriétaire : la couleur d’origine est écrite en clair, donc elle ne suit plus un fond sombre.
  assert.deepEqual(restore(null, { textColor: '#d92d20' }), { updates: [{ textColor: '#29263d' }], edits: [] });
  assert.deepEqual(restore(null, {}), { updates: [], edits: [] });
  assert.deepEqual(restore(passage, {}), { updates: [], edits: [null] });
  const both = restore(passage, { textColor: '#d92d20' });
  assert.deepEqual(both.updates, []);
  assert.deepEqual(both.edits.map(format => format.label.runs), [[{ start: 0, end: 15, color: '#29263d' }]]);
});

test('an empty label only offers the settings kept by its object', () => {
  const target = labelTextTarget(label('', null, { fontWeight: 'bold' }), () => {});
  assert.deepEqual(['bold', 'italic', 'color', 'underline', 'strikethrough', 'family'].map(target.supports), [true, true, true, false, false, false]);
  assert.equal(target.lists, undefined);
  assert.equal(target.link, undefined);
});

test('a link placed from the bar covers the whole label and gives the reason of a refusal', async () => {
  let saved;
  const source = { ...label('Feuille de route'), edit: async change => { saved = change('Feuille de route', null); return Boolean(saved); } };
  const { link } = labelTextTarget(source, () => {});
  assert.equal(await link.save('https://exemple.test/plan'), undefined);
  assert.deepEqual(saved.label.runs, [{ start: 0, end: 16, link: 'https://exemple.test/plan' }]);

  const moved = labelTextTarget({ ...source, edit: async change => Boolean(change('Feuille de route 2027', null)) }, () => {});
  assert.match(await moved.link.save('https://exemple.test/plan'), /a changé/u);
});

test('while typing, a command styles the selected passage or the next characters', () => {
  const text = 'Atelier produit';
  const changes = [];
  const typing = [];
  const target = (selection, extra = {}) => richTextTarget({ text, format: null, selection, disabled: false, change: format => changes.push(format), report: () => {}, ...extra });
  target({ start: 8, end: 15 }).apply({ bold: true });
  assert.deepEqual(changes[0].label.runs, [{ start: 8, end: 15, bold: true }]);
  const caret = target({ start: 4, end: 4 }, { setTyping: patch => typing.push(patch) });
  assert.equal(caret.disabled, false);
  caret.apply({ italic: true });
  assert.deepEqual(typing, [{ italic: true }]);
  assert.equal(changes.length, 1);
  assert.equal(target({ start: 4, end: 4 }).disabled, true);
});

test('several objects show mixed values and only the settings they share', () => {
  const applied = [];
  const target = styledTextTarget({ bold: 'mixed', italic: false, busy: false, ink, apply: patch => applied.push(patch) });
  assert.deepEqual([target.value('bold'), target.value('italic'), target.supports('underline')], ['mixed', false, false]);
  target.apply({ bold: true });
  assert.deepEqual(applied, [{ bold: true }]);
});

test('the selection filter names each family once, in a stable order', () => {
  const objects = [
    { id: '1', type: 'image' }, { id: '2', type: 'rect' }, { id: '3', type: 'sticky' }, { id: '4', type: 'ellipse' }, { id: '5', type: 'arrow' },
    { id: '6', type: 'connector' }, { id: '7', type: 'rect', mindMapParentId: null }, { id: '8', type: 'document' }, { id: '9', type: 'frame' },
  ].map(object => ({ x: 0, y: 0, w: 10, h: 10, ...object }));
  assert.deepEqual([...countKinds(objects)], [['sticky', 1], ['shape', 2], ['connector', 2], ['mindMap', 1], ['frame', 1], ['image', 1], ['other', 1]]);
  assert.equal(objectKind(objects[6]), 'mindMap');
});

test('the colour grid is complete, unique and names its colours whatever their case', () => {
  assert.equal(colorColumns, 8);
  assert.equal(colorGrid.length % colorColumns, 0);
  assert.equal(new Set(colorGrid.map(({ value }) => value.toLowerCase())).size, colorGrid.length);
  assert.equal(new Set(colorGrid.map(({ label: name }) => name)).size, colorGrid.length);
  for (const { value, label: name } of colorGrid) {
    assert.match(value, /^#[\da-f]{6}(?:[\da-f]{2})?$/iu);
    assert.equal(gridColorName(value.toUpperCase()), name);
  }
});

test('a plain label breaks exactly like its rich version', () => {
  const measure = value => [...value].length * 10;
  const lines = (text, width, height = Infinity) => plainCanvasLines(text, { width, height }, 23, measure);
  assert.deepEqual(lines('Atelier produit du matin', 100), ['Atelier', 'produit du', 'matin']);
  assert.deepEqual(lines('Anticonstitutionnellement', 100), ['Anticonsti', 'tutionnell', 'ement']);
  assert.deepEqual(lines('a\n\nb', 100), ['a', '', 'b']);
  assert.deepEqual(lines('un deux trois quatre', 60, 46), ['un', 'deux']);

  const object = { id: 'texte', type: 'text', x: 0, y: 0, w: 104, h: 36 };
  for (const text of ['Atelier produit du matin', 'Anticonstitutionnellement', 'a\n\nb', '  retrait et  espaces  ']) {
    const layout = readRichCanvasTextLayout(object, text, plainLabelFormat(text), { x: 0, y: 0, width: 100, height: 400 }, '#29263d');
    const rich = layout.lines.map(({ start, end }) => text.slice(start, end).trimEnd());
    // Sans canevas, la mesure de repli du texte enrichi compte 0,55 cadratin par caractère.
    const plain = plainCanvasLines(text, { width: 100, height: 400 }, 23 * 1.35, value => [...value].length * 23 * 0.55);
    assert.deepEqual(plain.map(line => line.trimEnd()), rich, text);
  }
  assert.ok(Math.abs(plainCanvasBaseline(20, 27) - (16 + 3.5)) < 1e-9);
});

test('a text box takes the height of its lines and grows downwards, even when it is turned', () => {
  const text = { id: 'texte', type: 'text', x: 10, y: 20, w: 104, h: 36, text: 'Atelier produit du matin' };
  const { fontSize, padding } = textStyle(text);
  assert.equal(textBoxHeight(text, 1), Math.ceil(fontSize * 1.35 + padding * 2));
  assert.equal(textBoxHeight(text, 0), textBoxHeight(text, 1));
  const height = fittedTextHeight(text);
  assert.ok(height > textBoxHeight(text, 1));
  assert.equal(fittedTextHeight({ ...text, text: '' }), textBoxHeight(text, 1));

  assert.deepEqual(growText(text, 90), { h: 90 });
  const turned = { ...text, rotation: 90, rotationActive: true };
  const grown = { ...turned, ...growText(turned, 90) };
  // Le milieu du bord supérieur ne bouge pas : à 90°, il se trouve à droite du centre.
  const top = ({ x, y, w, h }) => [x + w / 2 + h / 2, y + h / 2];
  top(grown).forEach((value, axis) => assert.ok(Math.abs(value - top(turned)[axis]) < 1e-9));
});

test('shape labels sit at mid-height and small shapes keep room for their words', () => {
  assert.ok(centersShapeLabel({ type: 'rect' }) && centersShapeLabel({ type: 'ellipse' }) && centersShapeLabel({ type: 'rect', shape: 'bpmn-task' }));
  assert.ok(!centersShapeLabel({ type: 'text' }) && !centersShapeLabel({ type: 'rect', shape: 'bpmn-start' }));
  const padding = (w, h, type = 'rect') => textStyle({ id: 'a', type, x: 0, y: 0, w, h }).padding;
  assert.equal(padding(184, 104), 15);
  assert.ok(padding(58, 52) < 9);
  assert.equal(padding(10, 10), 4);
  assert.equal(padding(58, 52, 'card'), 15);
});
