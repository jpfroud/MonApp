import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { jsPDF } from 'jspdf';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { knownMaker, pageDiagnostic } from '../../src/mural-pdf/diagnostic.ts';
import { pdfOps, readingOrder, readMarks, TooComplexPage } from '../../src/mural-pdf/marks.ts';
import { notesFromCsv } from '../../src/mural-pdf/notes-csv.ts';
import { rebuild, rebuildLimits } from '../../src/mural-pdf/rebuild.ts';
import { sceneOf, sceneProblem, sceneScale } from '../../src/mural-pdf/scene.ts';
import { unpack } from '../../src/mural-pdf/unpack.ts';
import { paragraphs } from '../../src/mural-pdf/pasted.ts';
import { pdfFile, Sheet, workshopSheet } from '../support/mural-pdf.mjs';

// Fichiers inventés. Aucun export de Mural n’a servi : ces essais prouvent la lecture d’un PDF vectoriel, pas celle d’un vrai export.
async function read(bytes, { page: number = 1, limits } = {}) {
  const loading = getDocument({ data: new Uint8Array(bytes), fontExtraProperties: true, verbosity: 0 });
  const pdf = await loading.promise;
  try {
    const page = await pdf.getPage(number), { width, height, transform } = page.getViewport({ scale: 1 }), list = await page.getOperatorList();
    const layers = await pdf.getOptionalContentConfig(), fonts = new Map();
    const marks = readMarks(list, { width, height, transform, limits, visible: layer => layers.isVisible(layer),
      font: name => { if (!page.commonObjs.has(name)) return; fonts.set(name, page.commonObjs.get(name)); return fonts.get(name); } });
    let next = 0;
    const result = rebuild(marks, { id: () => `o${next += 1}` });
    return { width, height, marks, ...result, diagnostic: pageDiagnostic(list, marks, fonts, result.leftovers, result.counts) };
  } finally { await loading.destroy(); }
}
const draw = paint => { const sheet = new Sheet(); paint(sheet); return read(pdfFile([sheet])); };
const texts = ({ objects }) => objects.map(({ text }) => text).filter(Boolean);
const pageScene = page => ({ ...page, pictureBytes: 0, missing: 0 });

test('les gestes de dessin portent les numéros de la version installée de pdf.js', () => {
  for (const [name, number] of Object.entries(pdfOps)) assert.equal(number, OPS[name], name);
});

test('un atelier vectoriel devient des objets que le serveur accepte', async () => {
  const page = await read(pdfFile([workshopSheet()]));
  const { sticky, shape, text, line, area, frozen, shadow } = page.counts;
  assert.deepEqual({ sticky, shape, text, line, area, frozen, shadow }, { sticky: 4, shape: 4, text: 3, line: 2, area: 1, frozen: 1, shadow: 3 });
  const { objects, textFormats } = sceneOf([pageScene(page)], number => `Page ${number}`);
  assert.equal(textFormats.length, 0);
  for (const object of objects) assert.doesNotThrow(() => boardObjectInput(object), JSON.stringify(object));
  assert.equal(new Set(objects.map(({ layer }) => layer)).size, objects.length);
  const named = text => objects.find(object => object.text === text);
  assert.deepEqual([named('Une première idée assez longue').type, named('Une première idée assez longue').fill], ['sticky', '#ffe27a']);
  assert.ok(Math.abs(named('Penché').rotation - 12) < 0.1);
  assert.equal(named('Un paragraphe libre qui occupe plusieurs lignes parce que sa largeur est limitée.').type, 'text');
  const arrow = objects.find(({ type }) => type === 'connector');
  assert.deepEqual([arrow.fromId, arrow.toId, arrow.lineEndArrow], [named('Départ').id, named('Arrivée').id, 'arrow']);
  const area1 = objects.find(({ type }) => type === 'frame');
  assert.deepEqual(objects.filter(({ frameParentId }) => frameParentId === area1.id).map(({ type }) => type).sort(), ['sticky', 'sticky', 'sticky', 'sticky', 'text']);
  // Une zone vient avant ce qu’elle contient.
  for (const object of objects) if (object.frameParentId) assert.ok(object.layer > area1.layer);
});

test('ce que la page ne montre pas ne sort jamais', async () => {
  const page = await draw(sheet => {
    sheet.note(100, 100, '#ffe27a', ['Visible']);
    sheet.hidden(under => under.text(300, 200, 'Secret de calque').rect(300, 220, 90, 90, { fill: '#ff0000' }));
    sheet.text(500, 200, 'Secret sans encre', { mode: 3 });
    sheet.within(under => under.text(100, 700, 'Secret coupé').note(700, 700, '#a9e8c1', ['Secret hors cadre']), { clip: [900, 100, 200, 200] });
    sheet.text(2000, 200, 'Secret hors page').text(300, -50, 'Secret au-dessus');
    sheet.within(under => under.text(500, 400, 'Secret transparent'), { alpha: 0.01 });
    sheet.within(under => under.text(1000, 600, 'Début visible et fin coupée'), { clip: [990, 500, 110, 200] });
  });
  assert.doesNotMatch(JSON.stringify(page.objects), /Secret|coupée/u);
  assert.match(texts(page).join('\n'), /Début visible/u);
  assert.ok(page.counts.unseen >= 4);
  assert.equal(page.objects.filter(({ type }) => type === 'rect').length, 0);
});

test('un texte garde ses retours, ses mots en gras et son soulignement', async () => {
  const page = await draw(sheet => {
    sheet.rect(100, 100, 300, 200, { fill: '#ffffff', stroke: '#333333', width: 2 });
    sheet.text(116, 140, 'Liste').text(116, 160, '• un').text(116, 180, '• deux').text(116, 200, 'mot gras', { bold: true });
    sheet.text(600, 140, 'Lien souligné ici', { letters: true });
    sheet.rect(634.7, 142, 60, 1, { fill: '#222222' });
  });
  const box = page.objects.find(({ type }) => type === 'rect');
  assert.equal(box.text, 'Liste\n• un\n• deux\nmot gras');
  const runs = id => page.formats.find(({ objectId }) => objectId === id).format.label.runs;
  assert.deepEqual(runs(box.id), [{ start: 18, end: 26, bold: true }]);
  const free = page.objects.find(({ text }) => text === 'Lien souligné ici');
  assert.deepEqual(runs(free.id), [{ start: 5, end: 13, underline: true }]);
  assert.equal(page.counts.line, 0);
});

test('traits : tirets, coudes, deux pointes, contour rempli et trait mince rempli', async () => {
  const page = await draw(sheet => {
    sheet.rect(100, 100, 120, 80, { fill: '#ddeeff', stroke: '#333333' }).rect(500, 300, 120, 80, { fill: '#ddeeff', stroke: '#333333' });
    sheet.line([[222, 140], [560, 140], [560, 298]], { stroke: '#0077cc', width: 2, dash: [8, 5] });
    sheet.line([[800, 200], [1000, 200]], { stroke: '#333333', width: 2 }).polygon([[790, 200], [802, 194], [802, 206]], { fill: '#333333' }).polygon([[1010, 200], [998, 194], [998, 206]], { fill: '#333333' });
    // Les mêmes tirets, écrits un à un.
    sheet.paint(Array.from({ length: 20 }, (_, index) => `${100 + index * 14} 200 m ${108 + index * 14} 200 l`).join(' '), { stroke: '#cc0000', width: 2 });
    sheet.rect(800, 500, 300, 2, { fill: '#008800' });
  });
  const lines = page.objects.filter(({ points }) => points);
  assert.equal(lines.length, 4);
  const elbow = lines.find(({ stroke }) => stroke === '#0077cc');
  assert.deepEqual([elbow.type, elbow.lineRoute, elbow.linePattern], ['connector', 'elbow', 'dashed']);
  const both = lines.find(({ stroke }) => stroke === '#333333');
  assert.deepEqual([both.type, both.lineStartArrow, both.lineEndArrow, both.x, both.w], ['arrow', 'arrow', 'arrow', 790, 220]);
  const written = lines.find(({ stroke }) => stroke === '#cc0000');
  assert.deepEqual([written.type, written.linePattern, written.w], ['line', 'dashed', 274]);
  assert.deepEqual([lines.find(({ stroke }) => stroke === '#008800').type, page.leftovers.length], ['line', 0]);
});

test('un autre générateur, jsPDF, avec police incorporée', async () => {
  const pdf = new jsPDF({ unit: 'px', format: [900, 600], orientation: 'landscape', hotfixes: ['px_scaling'] });
  pdf.setFillColor('#ffe27a').rect(60, 60, 140, 140, 'F').setFontSize(12).text(['Idée une', 'Idée deux'], 130, 120, { align: 'center' });
  pdf.setFillColor('#ffffff').setDrawColor('#cc0000').setLineWidth(2).roundedRect(300, 60, 160, 90, 12, 12, 'FD').ellipse(600, 120, 80, 50, 'S');
  const page = await read(pdf.output('arraybuffer'));
  assert.deepEqual([page.counts.sticky, page.counts.shape, page.leftovers.length], [1, 2, 0]);
  assert.equal(page.objects[0].text, 'Idée une\nIdée deux');
});

test('rien ne disparaît en silence : chaque dessin visible a un objet ou une image à sa place', async () => {
  // Tirages reproductibles : une graine par essai.
  for (let seed = 1; seed <= 25; seed += 1) {
    let state = seed * 2654435761 % 2 ** 32;
    const pick = limit => (state = (state * 1664525 + 1013904223) % 2 ** 32) % limit;
    const placed = [];
    const page = await draw(sheet => {
      for (let cell = 0; cell < 24; cell += 1) {
        const x = 40 + (cell % 6) * 260, y = 40 + Math.floor(cell / 6) * 240, w = 60 + pick(120), h = 60 + pick(120), alpha = pick(4) ? 1 : 0.5;
        const look = [{ fill: '#a9e8c1' }, { stroke: '#224466', width: 1 + pick(6) }, { fill: '#ddeeff', stroke: '#224466', width: 2 }, { fill: '#111111' }][pick(4)];
        const drawing = [() => sheet.rect(x, y, w, h, look), () => sheet.round(x, y, w, h, 12, look), () => sheet.ellipse(x, y, w, h, look), () => sheet.image(x, y, w, h), () => sheet.gradient(x, y, w, h),
          () => sheet.polygon(Array.from({ length: 7 + pick(9) }, () => [x + pick(w), y + pick(h)]).concat([[x, y], [x + w, y + h]]), look),
          () => sheet.curve([x, y], [x + w, y, x, y + h, x + w, y + h], { stroke: '#cc00cc', width: 3 }), () => sheet.line([[x, y], [x + w, y + h]], { stroke: '#000000', width: 1 }), () => sheet.text(x, y + 20, 'Mot libre')][pick(9)];
        sheet.within(drawing, { alpha });
        placed.push([x + 1, y + 1, 30, 18]);
      }
    });
    const boxes = [...page.objects.map(({ x, y, w, h }) => [x, y, w, h]), ...page.leftovers.map(({ box: { x0, y0, x1, y1 } }) => [x0, y0, x1 - x0, y1 - y0])];
    for (const [x, y, w, h] of placed) assert.ok(boxes.some(([bx, by, bw, bh]) => bx <= x + w && bx + bw >= x && by <= y + h && by + bh >= y), `graine ${seed}, place ${x},${y}`);
    for (const { op: _, ...object } of page.objects) assert.doesNotThrow(() => boardObjectInput(object));
  }
});

test('plusieurs milliers d’objets, vite et sans dépasser les limites', async () => {
  const sheet = new Sheet(14_000, 14_000);
  for (let index = 0; index < 5000; index += 1) sheet.note(20 + index % 80 * 170, 20 + Math.floor(index / 80) * 170, ['#ffe27a', '#a9e8c1'][index % 2], [`Note ${index}`, 'suite'], { shadow: false });
  const started = performance.now(), page = await read(pdfFile([sheet]));
  assert.equal(page.counts.sticky, 5000);
  assert.equal(page.objects.find(({ text }) => /^Note 4999/u.test(text)).type, 'sticky');
  assert.ok(performance.now() - started < 20_000);
  assert.equal(sceneProblem(sceneOf([pageScene(page)], String).objects, []), '');
  assert.equal(sceneProblem(Array.from({ length: 10_001 }, () => ({})), []), 'objects');
  assert.equal(sceneProblem([{ text: 'x'.repeat(7 * 1024 ** 2) }], []), 'bytes');
});

test('une page piégée s’arrête au lieu de tout prendre', async () => {
  const sheet = new Sheet();
  for (let index = 0; index < 400; index += 1) sheet.rect(index, index, 10, 10, { fill: '#ff0000' });
  const limits = { operations: 1e6, marks: 1e6, segments: 1e6, glyphs: 1e6 };
  for (const [name, value] of [['operations', 100], ['marks', 100], ['segments', 100]]) await assert.rejects(read(pdfFile([sheet]), { limits: { ...limits, [name]: value } }), TooComplexPage);
  // Des milliers de dessins que rien ne reconnaît tiennent dans un nombre borné d’images, sans en perdre.
  const odd = new Sheet(3000, 3000);
  for (let index = 0; index < 900; index += 1) { const x = index % 30 * 100, y = Math.floor(index / 30) * 100; odd.polygon([[x, y], [x + 30, y + 5], [x + 12, y + 12], [x + 40, y + 40], [x + 8, y + 30]], { fill: '#224466' }); }
  const { leftovers } = await read(pdfFile([odd]));
  assert.ok(leftovers.length <= rebuildLimits.leftovers);
  assert.equal(new Set(leftovers.flatMap(({ ops }) => ops)).size, 900);
});

test('un script, une action ou une pièce jointe du PDF ne donne rien', async () => {
  const sheet = new Sheet().note(100, 100, '#ffe27a', ['Bonjour']);
  const page = await read(pdfFile([sheet], { extra: '/OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> /AA << /WC << /S /URI /URI (https://piege.example/) >> >>' }));
  assert.deepEqual(texts(page), ['Bonjour']);
  assert.doesNotMatch(JSON.stringify(page), /alert|piege/u);
});

test('le diagnostic ne contient ni texte, ni nom, ni place', async () => {
  const sheet = workshopSheet();
  const { diagnostic } = await read(pdfFile([sheet], { producer: 'Skia/PDF m140' }));
  const written = JSON.stringify(diagnostic);
  for (const word of ['Zone', 'idée', 'atelier', 'Ombre', 'Helvetica', 'exemple', 'secret', '#ffe27a', '0b3d91']) assert.ok(!written.includes(word), word);
  assert.ok(diagnostic.signatures.length > 5 && diagnostic.counts.sticky === 4);
  assert.equal(knownMaker('Skia/PDF m140 Projet Secret', 'Autrice'), 'Skia/PDF');
  assert.equal(knownMaker('Projet Secret'), 'other');
  assert.equal(knownMaker(undefined), 'none');
});

test('pages réunies et taille ordinaire', async () => {
  const small = new Sheet(400, 300);
  for (let index = 0; index < 6; index += 1) small.note(10 + index * 30, 10, '#ffe27a', ['ok'], { side: 20, size: 4, shadow: false });
  const page = await read(pdfFile([small]));
  assert.equal(sceneScale(page.objects), 8);
  const { objects } = sceneOf([pageScene(page), pageScene({ ...page, objects: page.objects.map(object => ({ ...object, id: `b-${object.id}` })) })], number => `Page ${number}`);
  assert.deepEqual(objects.filter(({ type }) => type === 'frame').map(({ text, w }) => [text, w]), [['Page 1', 3200], ['Page 2', 3200]]);
  assert.equal(objects.filter(({ type, w, frameParentId }) => type === 'sticky' && w === 160 && frameParentId).length, 12);
});

test('écriture de droite à gauche', () => {
  assert.equal(readingOrder('םולש'), 'שלום');
  assert.equal(readingOrder('Bonjour 12'), 'Bonjour 12');
  assert.equal(readingOrder('2027 הנש'), 'שנה 2027');
});

test('CSV : colonnes reconnues par leur titre, sinon par leur contenu', () => {
  let next = 0;
  const id = () => `c${next += 1}`;
  const known = notesFromCsv('\uFEFFID,Text,BG Color,Position X,Position Y\n1,"Une idée, longue",#FFE27A,10,20\n2,Deux,rouge,300,20\n', id);
  assert.deepEqual(known.objects.map(({ text, fill, x, y }) => [text, fill, x, y]), [['Une idée, longue', '#ffe27a', 10, 20], ['Deux', '#fff1a5', 300, 20]]);
  const guessed = notesFromCsv('1;2026-12-31;Première idée\n2;2026-12-31;Deuxième idée\n', id);
  assert.deepEqual(guessed.objects.map(({ text }) => text), ['Première idée', 'Deuxième idée']);
  assert.equal(notesFromCsv('1,2\n3,4\n', id), undefined);
  assert.equal(notesFromCsv('', id), undefined);
  for (const object of [...known.objects, ...guessed.objects]) assert.doesNotThrow(() => boardObjectInput(object));
  assert.deepEqual(paragraphs('un\r\ndeux\r\n\r\ntrois'), ['un\ndeux', 'trois']);
});

test('archive : un PDF d’abord, un CSV sinon, et jamais plus que les limites', () => {
  const files = { 'data/notes.csv': strToU8('text\nUn'), 'page.html': strToU8('<script>1</script>'), 'mural.pdf': strToU8('%PDF-1.7') };
  assert.equal(unpack(zipSync(files)).name, 'mural.pdf');
  assert.equal(unpack(zipSync({ 'data/notes.csv': files['data/notes.csv'], 'page.html': files['page.html'] })).name, 'notes.csv');
  assert.equal(unpack(zipSync({ 'page.html': files['page.html'] })), undefined);
  assert.equal(unpack(zipSync(Object.fromEntries(Array.from({ length: 2100 }, (_, index) => [`${index}.csv`, strToU8('a')])))), undefined);
  // Une archive qui annonce des milliards d’octets, ou bien moins que son contenu.
  for (const size of [0xfffffff0, 4]) {
    const lying = zipSync({ 'a.pdf': new Uint8Array(1_000_000) }), view = new DataView(lying.buffer);
    let end = lying.length - 22;
    const directory = view.getUint32(end + 16, true);
    view.setUint32(directory + 24, size, true);
    const read = unpack(lying);
    assert.ok(!read || read.bytes.length <= 1_000_000);
  }
  assert.equal(unpack(new Uint8Array([0x50, 0x4b, 3, 4])), undefined);
});
