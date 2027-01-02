import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderBoardPdf } from '../../src/board-pdf.ts';
import { coverBudget, hidesTexts, labelCovers, recordTexts, textBox, textInside } from '../../src/pdf-text.ts';

const jpeg = new Blob([Uint8Array.of(255, 216, 255, 192, 0, 17, 8, 0, 100, 0, 200, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217)], { type: 'image/jpeg' });
const line = (text, x = 10, y = 20, fields) => ({ text, x, y, width: 60, size: 12, angle: 0, ...fields });
const box = (x, y, width, height) => ({ x, y, width, height });

const steps = Object.fromEntries(['save', 'restore', 'beginPath', 'rect', 'roundRect', 'clip'].map(name => [name, () => undefined]));

test('a drawn line keeps its place on the board, whatever its alignment, its rotation and the picture’s scale', () => {
  const drawn = [];
  const context = { ...steps, font: '650 12px sans-serif', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1, transform: { a: 2, b: 0, c: 0, d: 2, e: 200, f: 100 },
    fillText: (...parts) => drawn.push(parts), measureText: text => ({ width: text.length * 10 }), getTransform() { return this.transform; } };
  const recorded = recordTexts(context, { x: -100, y: -50 }, 2);
  context.fillText('Idée', 5, 7);
  context.textAlign = 'center';
  context.fillText('Idée', 5, 7, 20);
  context.transform = { a: 0, b: 4, c: -4, d: 0, e: 200, f: 100 };
  context.textAlign = 'left';
  context.fillText('Idée', 0, 0);
  context.fillText('   ', 0, 0);
  context.globalAlpha = 0;
  context.fillText('Invisible', 0, 0);
  context.globalAlpha = 1;
  context.fillStyle = 'rgba(0, 0, 0, 0)';
  context.fillText('Transparent', 0, 0);
  assert.equal(drawn.length, 6);
  assert.deepEqual(recorded.take(), [line('Idée', 5, 7, { width: 40 }), line('Idée', -5, 7, { width: 20 }), line('Idée', 0, 0, { width: 80, size: 24, angle: 90 })]);
  assert.deepEqual(recorded.take(), []);
});

test('a line cut by its frame leaves its hidden end out of the file', () => {
  const context = { ...steps, font: '10px monospace', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1, transform: { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 },
    fillText: () => undefined, measureText: text => ({ width: text.length * 10 }), getTransform() { return this.transform; } };
  const recorded = recordTexts(context, { x: 0, y: 0 }, 2);
  const write = (text, x, y) => { context.fillText(text, x, y); return recorded.take().map(({ text, x, width }) => [text, x, width]); };
  context.save();
  context.beginPath();
  context.roundRect(0, 0, 100, 50, 8);
  context.clip();
  context.save();
  context.beginPath();
  context.rect(20, 0, 200, 50);
  context.clip();
  assert.deepEqual(write('0123456789 jeton', 20, 20), [['01234567', 20, 80]], 'les deux cadres comptent');
  assert.deepEqual(write('abcdef', 0, 20), [['cdef', 20, 40]], 'le début aussi');
  assert.deepEqual(write('dessous', 20, 90), []);
  assert.deepEqual(write('ailleurs', 300, 20), []);
  assert.deepEqual(write('juste ce', 20, 20), [['juste ce', 20, 80]]);
  context.restore();
  assert.deepEqual(write('ab', 0, 20), [['ab', 0, 20]]);
  context.restore();
  assert.deepEqual(write('jeton', 300, 90), [['jeton', 300, 50]]);
});

test('what an object covers is not written in the file', () => {
  const text = textBox(line('Secret')), outline = box(0, 0, 200, 100);
  const hides = (fields, background) => Boolean(hidesTexts({ id: 'a', x: 0, y: 0, w: 200, h: 100, ...fields }, outline, coverBudget(), background)?.(text));
  for (const type of ['sticky', 'rect', 'image', 'table', 'frame']) assert.equal(hides({ type }), true, type);
  assert.equal(hides({ type: 'text' }), false);
  assert.equal(hides({ type: 'text' }, true), true, 'un texte posé sur un fond');
  assert.equal(hides({ type: 'rect', fill: '#ffffff00' }), false);
  assert.equal(hides({ type: 'rect', fill: '#ffffff00' }, true), true, 'une forme sans fond aux mots surlignés');
  for (const type of ['code', 'document', 'chart', 'file']) assert.equal(hides({ type, fill: '#ffffff00', strokeWidth: 0 }), true, `${type} peint toujours son fond`);
  assert.equal(hides({ type: 'image', fill: '#ffffff00' }), true, 'une image sans fond');
  assert.equal(hides({ type: 'rect', opacity: 0 }), false);
  assert.equal(hides({ type: 'connector' }), false);
  const stroke = (points, fields) => hides({ type: 'pen', strokeWidth: 4, points, ...fields });
  assert.equal(stroke([{ x: 0, y: 16 }, { x: 200, y: 16 }]), true, 'rayé');
  assert.equal(stroke([{ x: 0, y: 40 }, { x: 200, y: 40 }]), false, 'souligné');
  assert.equal(stroke([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }]), false, 'entouré');
  assert.equal(stroke([{ x: 0, y: 16 }, { x: 200, y: 16 }], { opacity: 0.4 }), false, 'surligné');
  assert.equal(hides({ type: 'line', strokeWidth: 32 }), true, 'barré d’une ligne épaisse');
  assert.equal(hides({ type: 'line', strokeWidth: 2 }), false);
  const leaning = line('Secret', 50, 40, { angle: 45, width: 120, size: 20 });
  assert.equal(hidesTexts({ id: 'a', type: 'line', x: 0, y: 0, w: 200, h: 100, strokeWidth: 12 }, outline, coverBudget())(textBox(leaning), leaning.size), true, 'un texte penché aussi');
  const framed = { type: 'rect', shape: 'rectangle', fill: 'none' };
  assert.equal(hides({ ...framed, strokeWidth: 12 }), true, 'sous un contour épais');
  assert.equal(hides({ ...framed, strokeWidth: 3 }), false, 'à l’intérieur');
  assert.equal(hides({ ...framed, shape: 'diamond', strokeWidth: 12 }), true);
  assert.equal(labelCovers(line('oui', 20, 22))(line('Secret')), true);
  assert.equal(labelCovers(line('oui', 20, 90))(line('Secret')), false);
  const spent = { left: 0 };
  assert.equal(hidesTexts({ id: 'a', type: 'rect', x: 900, y: 900, w: 1, h: 1 }, box(900, 900, 1, 1), spent)(text), true, 'budget épuisé');
  assert.equal(textInside(line('Secret'), box(0, 0, 40, 40)), false);
  assert.equal(textInside(line('Secret'), box(40, 0, 40, 40)), true);
});

test('the text of a page is searchable in place, in any script', async () => {
  const texts = [line('L’été, cœur à 5 €'), line('Привет', 10, 60), line('Go 🚀 日本', 10, 90), line('Au bord', 170, 40), line('L’été, cœur à 5 €')];
  const pdf = await renderBoardPdf([], { x: 0, y: 0, w: 200, h: 100 }, async () => ({ image: jpeg, width: 200, height: 100, texts }));
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const page = await (await getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), verbosity: 0 }).promise).getPage(1);
  const items = (await page.getTextContent()).items.filter(({ str }) => str.trim());
  assert.deepEqual(items.map(({ str }) => str.trim()), ['L’été, cœur à 5 €', 'Привет', 'Go', '🚀', '日本']);
  const [{ transform, width }] = items, { width: sheet, height } = page.getViewport({ scale: 1 }), scale = sheet / 200;
  assert.ok(Math.abs(transform[4] - 10 * scale) < 0.1 && Math.abs(height - transform[5] - 20 * scale) < 0.1, JSON.stringify(transform));
  // jsPDF mesure « œ » un peu trop étroit : le reste tombe juste.
  assert.ok(Math.abs(width - 60 * scale) < 3, `${width}`);
});

test('every writing system is found in the file, in reading order, and keeps its place', async () => {
  const written = ['会议记录，第二版', '「全体会議」を開きます。', '다음 주 회의', 'समीक्षा पूरी करनी है', 'การออกแบบผลิตภัณฑ์', 'مرحبا بكم في الاجتماع', 'שלום עולם', 'Đà Nẵng — Łódź', '👨‍👩‍👧‍👦 👍🏽 équipe'];
  const texts = written.map((text, index) => line(text, 10, 10 + index * 9, { size: 8, width: 90 }));
  const pdf = await renderBoardPdf([], { x: 0, y: 0, w: 200, h: 100 }, async () => ({ image: jpeg, width: 200, height: 100, texts }));
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const page = await (await getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), verbosity: 0 }).promise).getPage(1);
  const lines = new Map();
  for (const { str, transform: [, , , , left, height], width } of (await page.getTextContent()).items) {
    if (str) lines.set(height, { text: (lines.get(height)?.text ?? '') + str, left: Math.min(left, lines.get(height)?.left ?? left), right: Math.max(left + width, lines.get(height)?.right ?? 0) });
  }
  const scale = page.getViewport({ scale: 1 }).width / 200;
  // Un lecteur rend une ligne arabe mot par mot, de gauche à droite : chaque mot y est dans l’ordre de ses lettres.
  const words = text => text.split(' ').sort();
  assert.deepEqual([...lines.values()].map(({ text }) => words(text)), written.map(words));
  for (const { left, right } of lines.values()) assert.ok(Math.abs(left - 10 * scale) < 0.1 && Math.abs(right - 100 * scale) < 0.5, `${left} ${right}`);
  assert.ok(pdf.size < 12_000, `${pdf.size} octets : aucune police n’est embarquée`);
});
