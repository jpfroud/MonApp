import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    return next(`${specifier}.ts`, context);
  }
} });
const { bidiLevels, directedParts, joinedPiece, lineDirections, readsRightToLeft, visualOrder, writesRightToLeft } = await import('../../src/bidi.ts');
const { moveRichCanvasCaret, plainLabelFormat, readRichCanvasTextLayout, richCanvasCaret, richCanvasOffsetAt, richCanvasSelectionBoxes, visitRichCanvasText } = await import('../../src/board-rich-text-canvas.ts');
const { renderBoardSvg, renderRichBoardSvg } = await import('../../src/board-svg.ts');
const { buildEditablePowerPointScene } = await import('../../src/board-pptx-editable-scene.ts');
const { renderEditableBoardPresentationPptx } = await import('../../src/board-pptx.ts');
const { strFromU8, unzipSync } = await import('fflate');

const levels = text => [...bidiLevels(text)].join('');
/** Le texte tel qu’il se lit à l’écran, de gauche à droite. */
const seen = text => visualOrder([...bidiLevels(text)]).map(index => text[index]).join('');

test('l’ordre affiché suit la norme : ponctuation, chiffres, parenthèses et mots latins', () => {
  assert.equal(levels('Réunion à 14:30'), '0'.repeat(15));
  assert.equal(writesRightToLeft('Réunion «\u00a0été\u00a0» 😀 — 12,5\u202f%'), false);
  assert.equal(seen('שלום, עולם!'), '!םלוע ,םולש');
  assert.equal(seen('שלום abc 123'), 'abc 123 םולש');
  assert.equal(seen('מחיר 12.5%'), '12.5% ריחמ');
  assert.equal(seen('abc שלום.'), 'abc םולש.');
  assert.equal(seen('abc (שלום) x'), 'abc (םולש) x');
  // Après une lettre arabe, un nombre et sa ponctuation gardent leur sens.
  assert.equal(seen('مرحبا 12.5'), '12.5 ابحرم');
  assert.deepEqual([readsRightToLeft('12 שלום a'), readsRightToLeft('a שלום'), readsRightToLeft('123')], [true, false, false]);
  assert.deepEqual(lineDirections('abc\nשלום עולם\nx', ['abc', 'שלום', 'עולם', 'x']), [false, true, true, false]);
  assert.deepEqual(lineDirections('שם\tגיל רחוק', ['שם\tגיל…']), [true]);
  assert.equal(lineDirections('abc', ['abc']), undefined);
});

test('un mot arabe peint en deux morceaux garde ses lettres liées', () => {
  const word = 'مرحبا';
  assert.equal(joinedPiece(word, 2, 4), 'حب\u200d'); // « ر » ne se lie pas à la suivante, « ب » si.
  assert.equal(joinedPiece(word, 4, 5), '\u200dا');
  assert.equal(joinedPiece('שלום', 1, 2), 'ל');
  assert.deepEqual(directedParts([{ text: 'שלום ' }, { text: 'https://a.b', link: 1 }], true).map(({ text, rtl, link }) => [text, rtl, link]),
    [['https://a.b', false, 1], ['שלום ', true, undefined]]);
});

const box = { x: 0, y: 0, width: 400, height: 200 };
const text = (value, more) => ({ id: value, type: 'text', x: 0, y: 0, w: 400, h: 200, fontSize: 20, text: value, ...more });
const layoutOf = (value, label, more) => readRichCanvasTextLayout(text(value, more), value, label ? { version: 1, label: { basis: value, ...label } } : plainLabelFormat(value), box, '#000000');
const painted = layout => {
  const words = [];
  visitRichCanvasText(layout, box, { text: (value, x, _, { fontWeight }, rtl) => words.push({ value, x, bold: fontWeight === 700, rtl }) });
  return words;
};
const advance = 20 * 0.55; // Sans navigateur, chaque signe a cette largeur.

test('un mot en gras ne change pas l’ordre d’une phrase', () => {
  const value = 'אחת שתיים שלוש';
  const [first, second, third] = painted(layoutOf(value, { runs: [{ start: 4, end: 9, bold: true }] }));
  assert.deepEqual([first.bold, second.bold, third.bold], [false, true, false]);
  assert.ok(first.x > second.x && second.x > third.x, 'le premier mot est le plus à droite');
  assert.equal(first.x + 4 * advance, 400, 'sans alignement choisi, la ligne commence à droite');
  assert.equal(painted(layoutOf(value, undefined, { textAlign: 'left' }))[0].x, 0);
  const latin = painted(layoutOf('un deux trois', { runs: [{ start: 3, end: 7, bold: true }] }));
  assert.ok(latin[0].x === 0 && latin.every(({ rtl }) => rtl === undefined));
});

test('le curseur, la sélection et le clic suivent le texte peint', () => {
  const value = 'אבג abc דהו';
  const layout = layoutOf(value);
  const caret = offset => richCanvasCaret(layout, box, offset).x;
  const right = 400, width = value.length * advance;
  assert.ok(Math.abs(caret(0) - right) < 1e-6);
  assert.ok(Math.abs(caret(1) - (right - advance)) < 1e-6);
  assert.ok(Math.abs(caret(value.length) - (right - width)) < 1e-6);
  // « abc » se lit de gauche à droite au milieu : ses trois lettres avancent vers la droite.
  assert.ok(caret(5) < caret(6) && caret(6) < caret(7));
  for (let offset = 0; offset <= value.length; offset++) {
    const back = richCanvasOffsetAt(layout, box, { x: caret(offset), y: 5 });
    assert.ok(Math.abs(caret(back) - caret(offset)) < 1e-6, `aller et retour, ${offset}`);
  }
  assert.equal(richCanvasOffsetAt(layout, box, { x: 0, y: 5 }), value.length);
  assert.equal(richCanvasOffsetAt(layout, box, { x: 400, y: 5 }), 0);
  assert.equal(moveRichCanvasCaret(layout, box, 5, 'Home').offset, 0);
  assert.equal(moveRichCanvasCaret(layout, box, 5, 'End').offset, value.length);
  // Choisir « ג a » : deux morceaux séparés à l’écran, de la bonne largeur en tout.
  const boxes = richCanvasSelectionBoxes(layout, box, { start: 2, end: 5 });
  assert.equal(boxes.length, 2);
  assert.ok(Math.abs(boxes.reduce((sum, part) => sum + part.width, 0) - 3 * advance) < 1e-6);
  assert.equal(richCanvasSelectionBoxes(layout, box, { start: 0, end: value.length }).length, 1);
});

test('une liste lue de droite à gauche porte ses puces à droite de ses mots', () => {
  const value = 'אחת\nשתיים';
  const layout = layoutOf(value, { list: [{ start: 0, kind: 'ordered', depth: 1 }, { start: 4, kind: 'ordered', depth: 1 }] });
  const [marker, first, next, second] = painted(layout);
  assert.deepEqual([marker.value, next.value], ['1.', '2.']);
  assert.ok(marker.x > first.x && marker.x === next.x);
  assert.ok(Math.abs(first.x + 3 * advance - (second.x + 5 * advance)) < 1e-6, 'les lignes commencent au même bord droit');
  assert.ok(marker.rtl);
});

test('SVG et PowerPoint gardent le sens, l’alignement et l’ordre des mots', async () => {
  const value = 'אחת שתיים.';
  const plain = await renderBoardSvg([text(value)]).text();
  assert.match(plain, /<text [^>]*x="39[\d.]+"[^>]*direction="rtl" text-anchor="start"[^>]*>אחת שתיים\.</u);
  const rich = await (await renderRichBoardSvg([text(value)], {}, new Map([[value, { version: 1, label: { basis: value, runs: [{ start: 4, end: 9, bold: true }] } }]]))).text();
  const parts = [...rich.matchAll(/<text [^>]*?\bx="([\d.]+)"[^>]*direction="rtl" text-anchor="end"[^>]*>([^<]*)</gu)].map(([, x, words]) => [Number(x), words]);
  assert.deepEqual(parts.map(([, words]) => words), ['אחת ', 'שתיים', '.']);
  assert.ok(parts[0][0] > parts[1][0] && parts[1][0] > parts[2][0]);
  assert.doesNotMatch(await renderBoardSvg([text('Réunion à 14:30')]).text(), /direction/u);
  const area = { id: 'zone', type: 'frame', text: 'Zone', x: 0, y: 0, w: 500, h: 300 };
  const slides = buildEditablePowerPointScene([area, { ...text(`${value}\nabc`), frameParentId: 'zone', x: 20, y: 40 }], undefined, new Set(), []);
  const markup = strFromU8(unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer()))['ppt/slides/slide1.xml']);
  assert.match(markup, /<a:pPr algn="r" rtl="1"\/>.*?אחת שתיים\..*?<a:pPr algn="l"\/>.*?abc/u);
});

test('une cellule d’hébreu garde son côté en SVG quand un de ses mots est en gras', async () => {
  const cell = 'אחת שתיים', table = { id: 'table', type: 'table', x: 0, y: 0, w: 400, h: 120, text: `canevif/table\n${JSON.stringify([['Nom'], [cell]])}` };
  const ends = async tableWords => {
    const markup = await (await renderBoardSvg([table], { tableWords })).text();
    return Math.max(...[...markup.matchAll(/<text [^>]*?\bx="([\d.]+)"[^>]*direction="rtl"[^>]*>/gu)].map(([, x]) => Number(x)));
  };
  const plain = await ends(), bold = await ends(new Map([['table', new Map([['1:0', { version: 1, label: { basis: cell, runs: [{ start: 0, end: 3, bold: true }] } }]])]]));
  // Le mot en gras se pose à part, par son bord gauche : un mot de moins, jamais l’autre côté.
  assert.ok(plain > 300 && bold <= plain && plain - bold < 60, `${plain} ${bold}`);
});
