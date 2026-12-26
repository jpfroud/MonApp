import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { rebaseBoardRichTextDraft } from '../../src/board-rich-text-draft.ts';
import { createBoardRichTextFragment, pasteBoardRichTextFragment } from '../../src/board-rich-text-fragment.ts';
import { projectBoardRichTextLine } from '../../src/board-rich-text-layout.ts';
import { applyBoardRichTextSelectionStyle, sampleBoardRichTextSelectionStyle } from '../../src/board-rich-text-selection.ts';
import { colorContrast } from '../../src/canvas-object-style.ts';
import { highlightColors, isHighlightShortcut, keepSavedHighlights, lastHighlight, rememberHighlight, toggledHighlight } from '../../src/text-highlight.ts';

const hook = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    return next(`${specifier}.ts`, context);
  }
} });
const { renderRichBoardSvg } = await import('../../src/board-svg.ts');
const { caretValue, selectedValue } = await import('../../src/board-rich-text-marks.ts');
const { buildEditablePowerPointScene } = await import('../../src/board-pptx-editable-scene.ts');
const { highlightedFormats } = await import('../../src/visitor/highlighted-formats.ts');
hook.deregister();

const [yellow, green] = highlightColors.map(({ value }) => value);
const format = (basis, ...runs) => ({ version: 1, label: { basis, runs } });
const base = { fontSize: 20, fontWeight: 550, normalWeight: 550, fontStyle: 'normal', textColor: '#ffffff', automaticColor: '#ffffff', automatic: true };
const inkOf = (run, more) => projectBoardRichTextLine('ABC', { basis: 'ABC', runs: [{ start: 0, end: 3, ...run }] }, { start: 0, end: 3 }, { ...base, ...more }, () => 1).segments[0].style.color;

test('l’encre automatique se lit sur chaque surlignage ; une couleur choisie reste celle de la personne', () => {
  for (const { value } of [...highlightColors, { value: '#1d2a35' }, { value: '#808080' }]) {
    assert.ok(colorContrast(inkOf({ highlight: value }), value) >= 4.5, value);
    assert.ok(colorContrast(inkOf({ highlight: value, color: '#29263d' }, { textColor: '#c62828', automatic: false }), value) >= 4.5, value);
  }
  assert.equal(inkOf({}), '#ffffff');
  assert.equal(inkOf({ highlight: yellow }, { textColor: '#c62828', automatic: false }), '#c62828');
  assert.equal(inkOf({ highlight: yellow, color: '#c62828' }), '#c62828');
});

test('surligner un passage garde ses autres styles, se retire seul et se lit dans la barre', () => {
  const text = 'un deux trois';
  const bold = format(text, { start: 0, end: 7, bold: true });
  const { format: marked } = applyBoardRichTextSelectionStyle(text, bold, { start: 3, end: 13 }, { highlight: yellow });
  assert.deepEqual(marked.label.runs, [{ start: 0, end: 3, bold: true }, { start: 3, end: 7, bold: true, highlight: yellow }, { start: 7, end: 13, highlight: yellow }]);
  const read = (start, end) => selectedValue(marked, {}, { start, end }, 'highlight');
  assert.deepEqual([read(3, 13), read(0, 5), read(0, 2)], [yellow, 'mixed', '']);
  assert.equal(caretValue(marked, {}, 13, 'highlight'), yellow);
  assert.equal(caretValue(marked, {}, 13, 'highlight', { highlight: null }), '');
  assert.deepEqual(applyBoardRichTextSelectionStyle(text, marked, { start: 0, end: 13 }, { highlight: null }).format, bold);
  assert.equal(applyBoardRichTextSelectionStyle(text, null, { start: 0, end: 2 }, { highlight: 'jaune' }).ok, false);
  assert.equal(sampleBoardRichTextSelectionStyle(text, marked, { start: 7, end: 13 }).style.highlight, yellow);
  assert.equal(sampleBoardRichTextSelectionStyle(text, marked, { start: 3, end: 13 }).reason, 'mixed-style');
  // La frappe prolonge le passage ; un collage le porte ailleurs.
  assert.deepEqual(rebaseBoardRichTextDraft(text, `${text}!`, marked).format.label.runs.at(-1), { start: 7, end: 14, highlight: yellow });
});

test('copié et collé, le surlignage suit le texte ; là où il ne se garde pas, le reste se colle', () => {
  const source = format('un deux', { start: 3, end: 7, bold: true, highlight: green });
  const { fragment } = createBoardRichTextFragment('un deux', source, { start: 3, end: 7 });
  const at = { start: 0, end: 0 };
  assert.deepEqual(pasteBoardRichTextFragment('ici', null, at, fragment).format.label.runs, [{ start: 0, end: 4, bold: true, highlight: green }]);
  assert.deepEqual(pasteBoardRichTextFragment('ici', null, at, fragment, { lists: true, links: true }).format.label.runs, [{ start: 0, end: 4, bold: true }]);
  // Un visiteur colle dans un texte surligné par un membre.
  const kept = pasteBoardRichTextFragment('ici', format('ici', { start: 0, end: 3, highlight: yellow }), { start: 3, end: 3 }, fragment, { lists: true });
  assert.deepEqual(kept.format.label.runs, [{ start: 0, end: 3, highlight: yellow }, { start: 3, end: 7, bold: true }]);

  const copy = { kind: 'create', scene: { textFormats: [{ objectId: 'a', format: source }, { objectId: 'b', format: format('b', { start: 0, end: 1, highlight: yellow }) }] } };
  assert.equal(keepSavedHighlights(copy, true), copy);
  assert.deepEqual(keepSavedHighlights(copy, false).scene.textFormats, [{ objectId: 'a', format: format('un deux', { start: 3, end: 7, bold: true }) }]);
});

test('le raccourci reprend la dernière couleur et retire celle d’un passage déjà surligné', () => {
  const event = more => ({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'H', code: 'KeyH', ...more });
  assert.ok(isHighlightShortcut(event()));
  assert.ok(isHighlightShortcut(event({ key: 'р' })));
  assert.equal(isHighlightShortcut(event({ altKey: true })), false);
  assert.equal(isHighlightShortcut(event({ shiftKey: false })), false);
  assert.equal(isHighlightShortcut(event({ key: 'D' })), false);
  assert.equal(lastHighlight(), yellow);
  rememberHighlight(green);
  assert.deepEqual([toggledHighlight(''), toggledHighlight('mixed'), toggledHighlight(yellow)], [green, green, null]);
});

test('le SVG peint les fonds avant le texte et réunit deux passages voisins de même couleur ; le PowerPoint garde la couleur', async () => {
  const note = { id: 'note', type: 'text', text: 'un deux trois', x: 0, y: 0, w: 400, h: 60 };
  const marks = format(note.text, { start: 0, end: 3, bold: true, highlight: yellow }, { start: 3, end: 7, highlight: yellow }, { start: 8, end: 13, highlight: green });
  const svg = await (await renderRichBoardSvg([note], {}, new Map([[note.id, marks]]))).text();
  const painted = [...svg.matchAll(/<rect [^>]*fill="(#[\da-f]{6})"/gu)].map(([, color]) => color).filter(color => color === yellow || color === green);
  assert.deepEqual(painted, [yellow, green]);
  assert.ok(svg.lastIndexOf(green) < svg.indexOf('>un <'));

  const frame = { id: 'zone', type: 'frame', text: 'Zone', x: -20, y: -20, w: 600, h: 300 };
  const [slide] = buildEditablePowerPointScene([frame, { ...note, frameParentId: frame.id }], undefined, new Set(), [{ objectId: note.id, format: marks }]);
  const runs = [...slide.shapes.find(({ text }) => text === note.text).paragraphs()].flatMap(paragraph => paragraph.runs);
  assert.deepEqual(runs.map(({ highlight }) => highlight), [yellow, yellow, undefined, green]);
});

test('chez un visiteur, le surlignage suit ce qu’il écrit avant la réponse du serveur', () => {
  const object = { id: 'a', type: 'sticky', text: 'un deux', x: 0, y: 0, w: 10, h: 10 };
  const snapshot = { objects: [object], textHighlights: [{ objectId: 'a', marks: [{ start: 3, end: 7, highlight: yellow }] }] };
  const none = new Map();
  assert.deepEqual(highlightedFormats(snapshot, { objects: [object], formats: none }).get('a'), format('un deux', { start: 3, end: 7, highlight: yellow }));
  assert.deepEqual(highlightedFormats(snapshot, { objects: [{ ...object, text: 'et un deux' }], formats: none }).get('a').label.runs, [{ start: 6, end: 10, highlight: yellow }]);
  assert.equal(highlightedFormats(snapshot, { objects: [], formats: none }).size, 0);
  assert.equal(highlightedFormats(null, { objects: [], formats: none }), none);
});
