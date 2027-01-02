import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { jsPDF } from 'jspdf';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { boardTitle } from '../../src/mural-pdf/board-title.ts';
import { knownMaker, pageDiagnostic } from '../../src/mural-pdf/diagnostic.ts';
import { inkless, onlyBlocksWith, pdfOps, readingOrder, readMarks, TooComplexPage, wholeBlocks } from '../../src/mural-pdf/marks.ts';
import { notesFromCsv } from '../../src/mural-pdf/notes-csv.ts';
import { rebuild, rebuildLimits } from '../../src/mural-pdf/rebuild.ts';
import { sceneOf, sceneProblem, sceneScale } from '../../src/mural-pdf/scene.ts';
import { writeBlock } from '../../src/mural-pdf/text-lines.ts';
import { unpackAll } from '../../src/mural-pdf/unpack.ts';
import { paragraphs } from '../../src/mural-pdf/pasted.ts';
import { pdfFile, Sheet, textWidth, workshopSheet } from '../support/mural-pdf.mjs';
import { denseBoard, iconsBoard, mixedBoard, retrospectiveBoard } from '../support/pdfkit-board.mjs';

// Fichiers inventés. Aucun export de Mural n’a servi : ces essais prouvent la lecture d’un PDF vectoriel, pas celle d’un vrai export.
async function read(bytes, { page: number = 1, limits, links = [] } = {}) {
  const loading = getDocument({ data: new Uint8Array(bytes), fontExtraProperties: true, verbosity: 0 });
  const pdf = await loading.promise;
  try {
    const page = await pdf.getPage(number), { width, height, transform } = page.getViewport({ scale: 1 }), list = await page.getOperatorList();
    const layers = await pdf.getOptionalContentConfig(), fonts = new Map();
    const marks = readMarks(list, { width, height, transform, limits, visible: layer => layers.isVisible(layer),
      font: name => { if (!page.commonObjs.has(name)) return; fonts.set(name, page.commonObjs.get(name)); return fonts.get(name); } });
    let next = 0;
    const { info } = await pdf.getMetadata();
    const result = rebuild(marks, { id: () => `o${next += 1}`, links, blocks: knownMaker(info?.Producer, info?.Creator).includes('PDFKit') });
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
  const limits = { operations: 1e6, marks: 1e6, segments: 1e6, glyphs: 1e6, depth: 1e4 };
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

test('archive : un PDF d’abord, un CSV sinon, et jamais plus que les limites', async () => {
  const files = { 'data/notes.csv': strToU8('text\nUn'), 'page.html': strToU8('<script>1</script>'), 'mural.pdf': strToU8('%PDF-1.7') };
  assert.equal((await unpackAll(zipSync(files))).files[0].name, 'mural.pdf');
  assert.equal((await unpackAll(zipSync({ 'data/notes.csv': files['data/notes.csv'], 'page.html': files['page.html'] }))).files[0].name, 'notes.csv');
  assert.deepEqual((await unpackAll(zipSync({ 'un.pdf': files['mural.pdf'], 'deux.pdf': files['mural.pdf'] }))).files.map(({ name }) => name), ['un.pdf', 'deux.pdf']);
  assert.deepEqual((await unpackAll(zipSync({ 'page.html': files['page.html'] }))).files, []);
  assert.deepEqual((await unpackAll(zipSync(Object.fromEntries(Array.from({ length: 2100 }, (_, index) => [`${index}.csv`, strToU8('a')]))))).files, []);
  // Au-delà de dix, le reste est compté.
  const many = (await unpackAll(zipSync(Object.fromEntries(Array.from({ length: 14 }, (_, index) => [`${index}.pdf`, strToU8('%PDF')])))));
  assert.deepEqual([many.files.length, many.left], [10, 4]);
  // Une archive qui annonce des milliards d’octets, ou bien moins que son contenu.
  for (const size of [0xfffffff0, 4]) {
    const lying = zipSync({ 'a.pdf': new Uint8Array(1_000_000) }), view = new DataView(lying.buffer);
    let end = lying.length - 22;
    const directory = view.getUint32(end + 16, true);
    view.setUint32(directory + 24, size, true);
    const read = (await unpackAll(lying)).files;
    assert.deepEqual(read, [], `taille annoncée : ${size}`);
  }
  // Une entrée copiée qui annonce moins qu’elle ne contient, un second sommaire ZIP64, et neuf entrées qui montrent la même copie.
  const stored = zipSync({ 'a.pdf': [new Uint8Array(500_000), { level: 0 }] }), entry = view => view.getUint32(view.byteLength - 6, true);
  const short = stored.slice(), shortView = new DataView(short.buffer);
  shortView.setUint32(entry(shortView) + 24, 10, true);
  assert.equal((await unpackAll(short)).unreadable, true);
  const locator = new Uint8Array(stored.length + 20), cut = stored.length - 22;
  locator.set(stored.subarray(0, cut)); new DataView(locator.buffer).setUint32(cut, 0x07064b50, true); locator.set(stored.subarray(cut), cut + 20);
  assert.equal((await unpackAll(locator)).unreadable, true);
  const big = zipSync({ 'a.pdf': [new Uint8Array(30 * 1024 * 1024), { level: 0 }] }), start = entry(new DataView(big.buffer)), record = big.subarray(start, big.length - 22), copies = 9;
  const piled = new Uint8Array(start + record.length * copies + 22);
  piled.set(big.subarray(0, start));
  for (let index = 0; index < copies; index += 1) { piled.set(record, start + record.length * index); piled[start + record.length * index + 46] = 97 + index; }
  piled.set(big.subarray(big.length - 22), piled.length - 22);
  const piledView = new DataView(piled.buffer), tail = piled.length - 22;
  piledView.setUint16(tail + 8, copies, true); piledView.setUint16(tail + 10, copies, true); piledView.setUint32(tail + 12, record.length * copies, true);
  const pile = (await unpackAll(piled));
  assert.deepEqual([pile.files.length, pile.left], [3, 6]);
  assert.deepEqual((await unpackAll(new Uint8Array([0x50, 0x4b, 3, 4]))).files, []);
  // Deux fichiers du même nom, dans deux dossiers ou au même endroit : aucun ne disparaît sans être dit.
  assert.deepEqual((await unpackAll(zipSync({ 'a/mural.pdf': strToU8('%PDF un'), 'b/mural.pdf': strToU8('%PDF deux') }))).files.map(({ bytes }) => bytes.length), [7, 9]);
  // Un seul bloc très comprimé : honnête, il s’ouvre en rendant la main ; s’il annonce un octet, il est refusé.
  const bomb = zipSync({ 'a.pdf': new Uint8Array(60 * 1024 * 1024) }), bombView = new DataView(bomb.buffer), refused = { files: [], left: 0, unreadable: true };
  let pieces = 0;
  const pause = () => { pieces += 1; };
  assert.equal((await unpackAll(bomb, pause)).files[0].bytes.length, 60 * 1024 * 1024);
  assert.ok(pieces > 100, `${pieces} morceaux`);
  bombView.setUint32(entry(bombView) + 24, 1, true);
  assert.deepEqual(await unpackAll(bomb, pause), refused);
  /** Une archive d’une seule entrée, écrite à la main : son flux, ses tailles et ses drapeaux sont ce que l’essai veut. */
  const archive = (stream, announced, { name = 'a.pdf', flags = 0, size = stream.length, method = 8, comment = '' } = {}) => {
    const label = Buffer.from(name), local = Buffer.alloc(30), row = Buffer.alloc(46), end = Buffer.alloc(22);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8); local.writeUInt16LE(label.length, 26);
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(flags, 8); row.writeUInt16LE(method, 10); row.writeUInt32LE(size, 20); row.writeUInt32LE(announced, 24); row.writeUInt16LE(label.length, 28);
    const at = 30 + label.length + stream.length;
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + label.length, 12); end.writeUInt32LE(at, 16); end.writeUInt16LE(comment.length, 20);
    return new Uint8Array(Buffer.concat([local, label, stream, row, label, end, Buffer.from(comment)]));
  };
  const sound = Buffer.from('%PDF-1.7 bonjour'), packed = deflateRawSync(sound);
  // Huit mébioctets qui ne se compriment pas, soit deux mille morceaux, et un seul octet annoncé : la lecture s’arrête au début.
  pieces = 0;
  assert.deepEqual(await unpackAll(archive(deflateRawSync(randomBytes(8 << 20)), 1), pause), refused);
  assert.ok(pieces < 200, `${pieces} morceaux avant l’arrêt`);
  // Ce qu’écrivent les outils courants : tailles données après le contenu, nom en UTF-8 non déclaré, dossier à la manière de Windows, commentaire.
  const usual = await unpackAll(archive(packed, sound.length, { flags: 8, name: 'Dossier\\Réunion.pdf', comment: 'fait ici' }));
  assert.deepEqual(usual.files.map(({ name, bytes }) => [name, Buffer.from(bytes).toString()]), [['Réunion.pdf', sound.toString()]]);
  // Une table de codes impossible, répétée : un décompresseur écrit en JavaScript peut y passer très longtemps.
  const impossible = Buffer.concat(Array.from({ length: 4000 }, () => Buffer.from([0x05, 0xe0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])));
  for (const [what, bytes] of Object.entries({
    'données après la fin': archive(Buffer.concat([packed, Buffer.alloc(1 << 20)]), sound.length),
    'flux coupé': archive(packed.subarray(0, 8), sound.length),
    'table impossible': archive(impossible, 1000),
    'entrée chiffrée': archive(packed, sound.length, { flags: 1 }),
    'taille ZIP64': archive(packed, 0xffffffff),
    'taille au-delà du fichier': archive(packed, sound.length, { size: 5_000_000 }),
    'méthode inconnue': archive(packed, sound.length, { method: 14 }),
  })) assert.deepEqual(await unpackAll(bytes), refused, what);
  // Une annulation arrête la lecture au lieu de passer pour une archive abîmée.
  await assert.rejects(unpackAll(zipSync({ 'a.pdf': new Uint8Array(20 * 1024 * 1024) }), () => { throw new DOMException('stop', 'AbortError'); }), { name: 'AbortError' });
});

// Cas trouvés par les relectures.
const raw = lines => draw(sheet => sheet.write(...lines));
const middleOf = ({ x, y, w, h }) => [x + w / 2, y + h / 2];

test('découpe irrégulière, lettres absentes ou découpe par des lettres : le texte caché ne ressort pas', async () => {
  const round = await draw(sheet => sheet.within(under => {
    under.write(`q 300 600 m 300 655 255 700 200 700 c 145 700 100 655 100 600 c 100 545 145 500 200 500 c 255 500 300 545 300 600 c h W n`);
    under.text(150, 405, 'Dedans', { size: 14 }).text(102, 312, 'Secret de coin', { size: 6 }).rect(100, 300, 200, 200, { fill: '#a9e8c1' }).write('Q');
  }));
  assert.deepEqual(texts(round), ['Dedans']);
  // Le rectangle rempli sous une découpe ronde reste une image, ronde.
  assert.equal(round.objects.filter(({ type }) => type !== 'text').length, 0);
  assert.equal(round.leftovers.length, 1);
  const apart = await draw(sheet => sheet.write('q 100 100 50 50 re 700 700 50 50 re W n').text(400, 600, 'Secret entre deux').write('Q'));
  assert.doesNotMatch(JSON.stringify(apart.objects), /Secret/u);
  const letters = await raw(['q', 'BT 7 Tr /F1 40 Tf 1 0 0 1 100 500 Tm (O) Tj ET', 'BT 0 Tr /F1 16 Tf 1 0 0 1 100 500 Tm (Secret de lettre) Tj ET', 'Q']);
  assert.doesNotMatch(JSON.stringify(letters.objects), /Secret/u);
  // Les bouts d’une longue ligne aussi : seules les lettres dans la découpe restent.
  const long = await draw(sheet => sheet.write('q 100 480 m 300 480 l 310 495 l 300 510 l 100 510 l h W n').text(102, 505, 'Une ligne visible au début puis Secret', { size: 16 }).write('Q'));
  assert.match(texts(long)[0], /^Une ligne visible au début/u);
  assert.doesNotMatch(JSON.stringify(long.objects), /Secret/u);
  // Triangle et nœud papillon : leurs points sont sur les coins du cadre, leur vide aussi.
  for (const contour of ['100 500 m 300 500 l 300 700 l 100 500 l', '100 500 m 300 700 l 300 500 l 100 700 l']) {
    const folded = await draw(sheet => sheet.write(`q ${contour} W n`).text(150, 330, 'Secret', { size: 10 }).write('Q').within(under => under.text(110, 830, 'Montré'), { clip: [100, 800, 200, 60] }));
    assert.deepEqual(texts(folded), ['Montré'], contour);
  }
  // Le même triangle parcouru deux fois, et un tour qui oublie un coin : le vide reste vide.
  for (const [contour, x, y] of [['100 500 m 300 500 l 300 700 l 100 500 l 300 500 l 300 700 l', 110, 320], ['100 500 m 300 500 l 300 700 l 100 500 l 300 500 l 100 700 l', 180, 312]]) {
    assert.deepEqual(texts(await draw(sheet => sheet.write(`q ${contour} W* n`).text(x, y, 'Secret', { size: 8 }).write('Q'))), [], contour);
  }
  const flat = await raw(['BT /F1 16 Tf 0 Tz 1 0 0 1 100 500 Tm (Secret) Tj 100 Tz (Visible) Tj ET']);
  assert.deepEqual([texts(flat), Math.round(flat.objects[0].x), flat.leftovers.length, flat.counts.unseen], [['Visible'], 100, 0, 1]);
  // Une taille négative écrit vers la gauche, tête en bas : hors de cette découpe-ci, dans celle-là.
  const backwards = await raw(['q 400 480 200 40 re W n BT /F1 -16 Tf 1 0 0 1 400 500 Tm (Secret) Tj ET Q', 'q 200 680 200 40 re W n BT /F1 -16 Tf 1 0 0 1 400 700 Tm (Visible) Tj ET Q']);
  assert.deepEqual(texts(backwards), ['Visible']);
  assert.ok(Math.abs(Math.abs(backwards.objects[0].rotation) - 180) < 0.1 && backwards.objects[0].x + backwards.objects[0].w < 410);
  // En vertical, écarts et espacement montent ou descendent comme dans pdf.js : la suite du bloc part de là.
  const glyph = { unicode: 'a', width: 500, vmetric: [-1000, 500, 880], isSpace: false, isInFont: true };
  const list = [[pdfOps.beginText], [pdfOps.setFont, 'v', 10], [pdfOps.setCharSpacing, 3], [pdfOps.setTextMatrix, 1, 0, 0, 1, 50, 80], [pdfOps.showText, [glyph, 500, glyph]], [pdfOps.endText]];
  const { advances } = readMarks({ fnArray: list.map(([fn]) => fn), argsArray: list.map(([, ...args]) => args) }, { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100], font: () => ({ vertical: true, fontMatrix: [0.001, 0, 0, 0.001, 0, 0] }) });
  // Deux cadratins, moins deux espacements, plus un demi-cadratin d’écart : 10 - 3 + 5 + 10 - 3.
  assert.ok(Math.abs(advances.get(4) - 1900) < 1e-6);
  const inked = await raw(['q', 'BT 4 Tr /F1 40 Tf 1 0 0 1 100 500 Tm (O) Tj ET', 'BT 0 Tr /F1 16 Tf 1 0 0 1 100 500 Tm (Secret de lettre) Tj ET', 'Q']);
  assert.ok(inked.leftovers.length > 0 && inked.leftovers.every(({ hollow }) => hollow));
  const faint = await draw(sheet => sheet.text(100, 100, 'Blanc sur blanc', { color: '#ffffff' }).rect(100, 200, 300, 80, { stroke: '#333333' }).text(110, 245, 'Blanc dans un cadre', { color: '#ffffff' })
    .text(100, 400, 'Noir puis ').text(100 + textWidth('Noir puis ', 16), 400, 'blanc', { color: '#ffffff' }).rect(600, 100, 200, 100, { fill: '#112233' }).text(620, 150, 'Lisible', { color: '#ffffff' }));
  assert.equal(faint.counts.faint, 3);
});

test('l’ordre des couches suit le dessin : le contour peint en dernier ne cache pas le texte', async () => {
  const page = await draw(sheet => {
    sheet.rect(100, 100, 300, 160, { fill: '#ddeeff' }).text(250, 185, 'Au-dessus', { align: 'center' }).rect(100, 100, 300, 160, { stroke: '#224466', width: 2 });
    sheet.rect(600, 100, 200, 160, { fill: '#112233', stroke: '#000000' }).ellipse(650, 130, 100, 90, { fill: '#ffcc66', stroke: '#aa6600' });
    // Un dessin, un post-it posé dessus, puis un dessin voisin du premier.
    const star = (x, y) => sheet.polygon([[x, y], [x + 60, y + 9], [x + 22, y + 25], [x + 80, y + 80], [x + 15, y + 60]], { fill: '#224466' });
    star(100, 500);
    sheet.note(90, 490, '#ffe27a', ['Dessus'], { side: 90, shadow: false });
    star(183, 500);
  });
  const box = page.objects.find(({ text }) => text === 'Au-dessus');
  assert.deepEqual([box.type, box.fill, box.stroke], ['rect', '#ddeeff', '#224466']);
  assert.ok(page.objects.findIndex(({ fill }) => fill === '#112233') < page.objects.findIndex(({ fill }) => fill === '#ffcc66'));
  const note = page.objects.find(({ text }) => text === 'Dessus');
  assert.equal(page.leftovers.length, 2);
  assert.ok(page.leftovers[0].op < note.op && page.leftovers[1].op > note.op);
});

test('soulignement partiel d’un seul morceau, à la bonne place', async () => {
  const size = 16, before = textWidth('Lien ', size), word = textWidth('souligné', size);
  const page = await draw(sheet => sheet.text(100, 140, 'Lien souligné ici', { size }).rect(100 + before, 142, word, 1, { fill: '#222222' }).text(100, 240, 'Seul').rect(400, 242, 60, 1, { fill: '#222222' }));
  const linked = page.objects.find(({ text }) => text === 'Lien souligné ici');
  assert.deepEqual(page.formats.find(({ objectId }) => objectId === linked.id).format.label.runs, [{ start: 5, end: 13, underline: true }]);
  // Un trait loin des mots reste un trait.
  assert.equal(page.counts.line, 1);
});

test('chaque forme garde la sienne : losange de la taille d’un post-it, lignes parallèles, tailles de texte', async () => {
  const page = await draw(sheet => {
    sheet.note(100, 100, '#ffe27a', ['Un'], { shadow: false }).polygon([[369, 100], [438, 169], [369, 238], [300, 169]], { fill: '#a9e8c1' });
    sheet.paint([500, 520, 540, 560, 580].map(y => `600 ${y} m 700 ${y} l`).join(' '), { stroke: '#333333', width: 1 });
    sheet.rect(900, 100, 300, 200, { fill: '#ffffff', stroke: '#333333' }).text(1050, 180, 'Titre', { size: 32, align: 'center' }).text(1050, 215, 'corps du texte', { size: 14, align: 'center' });
  });
  assert.equal(page.objects.find(({ fill }) => fill === '#a9e8c1').shape, 'diamond');
  assert.deepEqual(page.objects.filter(({ stroke, type }) => stroke === '#333333' && type === 'line').map(({ w, h }) => [w, h]), Array(5).fill([100, 0]));
  assert.deepEqual(page.objects.filter(({ type }) => type === 'text').map(({ text, fontSize }) => [text, fontSize]), [['Titre', 32], ['corps du texte', 14]]);
});

test('surligneur, texte démesuré et image dans une zone', async () => {
  const long = 'mot '.repeat(2600).trim();
  const page = await draw(sheet => {
    sheet.rect(100, 100, 600, 500, { fill: '#eef2f5', stroke: '#8899a6' }).note(150, 150, '#ffe27a', ['Un'], { shadow: false }).note(350, 150, '#ffe27a', ['Deux'], { shadow: false }).image(150, 400, 120, 90);
    sheet.write('q 1 0 0 1 0 0 cm').rect(900, 100, 400, 400, { fill: '#ffe27a' });
    for (let line = 0; line < 65; line += 1) sheet.text(905, 106 + line * 6, long.slice(line * 160, line * 160 + 160).trim(), { size: 5 });
    sheet.write('Q');
  });
  assert.equal(page.leftovers[0].parent, page.objects.find(({ type }) => type === 'frame').id);
  const note = page.objects.find(({ text }) => text?.startsWith('mot mot'));
  assert.equal(page.counts.cutText, 1);
  assert.ok(note.text.length <= rebuildLimits.text);
  for (const { op: _, ...object } of page.objects) assert.doesNotThrow(() => boardObjectInput(object));
});

test('fichiers faits pour figer la page : refusés ou lus en peu de temps', async () => {
  const limited = async (paint, message) => {
    const started = performance.now();
    try { await draw(paint); } catch (error) { assert.ok(error instanceof TooComplexPage, `${message} : ${error}`); }
    assert.ok(performance.now() - started < 15_000, message);
  };
  await limited(sheet => sheet.write('BT /F1 16 Tf 1e12 0 0 1 100 500 Tm (a) Tj ET', 'BT /F1 1e12 Tf 1 0 0 1 100 500 Tm (a) Tj ET'), 'une lettre démesurée');
  await limited(sheet => sheet.write(`BT /F1 1 Tf 0.001 0 0 1 100 500 Tm [${'(a)-300'.repeat(300_000)}] TJ ET`), 'des centaines de milliers d’écarts');
  await limited(sheet => { for (let index = 0; index < 30_000; index += 1) sheet.rect(100 + index % 7, 100, 900, 700, { fill: '#a9e8c1' }); }, 'des rectangles empilés');
  const many = textWidth('a', 1) * 0.001;
  await limited(sheet => { sheet.write(`BT /F1 1 Tf 0.001 0 0 1 100 500 Tm (${'a'.repeat(300_000)}) Tj ET`); for (let index = 0; index < 10_000; index += 1) sheet.rect(100 + index * many * 25, 500.15, many * 12, 0.01, { fill: '#000000' }); }, 'des milliers de soulignements');
  await limited(sheet => { for (let index = 0; index < 3000; index += 1) sheet.rect(index % 60 * 20, Math.floor(index / 60) * 10, 18, 8, { fill: '#eeeeee', stroke: '#333333' }).rect(index % 60 * 20 + 2, Math.floor(index / 60) * 10 + 1, 6, 6, { fill: '#aa0000' }); for (let index = 0; index < 40_000; index += 1) sheet.text(1300 + index % 100 * 3, 600 + Math.floor(index / 100), 'a', { size: 1 }); }, 'des zones et des lettres isolées');
  await limited(sheet => sheet.write('BT 7 Tr /F1 9 Tf (x) Tj ET\n'.repeat(60_000)), 'des découpes par des lettres');
  // Cent mille textes d’un même bloc à redessiner : chacun ne remonte que jusqu’au précédent.
  const count = 200_000, begun = performance.now(), block = { fnArray: new Uint8Array(count).fill(pdfOps.showText), argsArray: Array(count).fill([[]]) };
  const odd = new Set(Array.from({ length: count / 2 }, (_, index) => index * 2 + 1)), advances = new Map(Array.from({ length: count }, (_, index) => [index, -500]));
  assert.equal(inkless(block, odd, { masks: new Set(), clippers: new Set(), advances }).size, count / 2);
  assert.equal(inkless(block, new Set(advances.keys()), { masks: new Set(), clippers: new Set(), advances }).size, 0);
  assert.ok(performance.now() - begun < 5000);
  // Un tracé qui découpe garde son encre dans un masque, et la perd ailleurs.
  assert.deepEqual([...inkless({ fnArray: [pdfOps.constructPath, pdfOps.constructPath], argsArray: [[pdfOps.fill, 'a'], [pdfOps.fill, 'b']] }, new Set(), { masks: new Set([0]), clippers: new Set([0, 1]), advances })], [[1, [pdfOps.endPath, 'b']]]);
  // Un tracé posé au milieu d’un bloc de texte n’arrête pas la remontée.
  const mixed = { fnArray: [pdfOps.beginText, pdfOps.showText, pdfOps.constructPath, pdfOps.showText], argsArray: [[], [[]], [pdfOps.fill, 'a'], [[]]] };
  assert.deepEqual([...inkless(mixed, new Set([3]), { masks: new Set(), clippers: new Set([2]), advances }).keys()].sort(), [1, 2]);
  assert.deepEqual([...inkless(mixed, new Set([2, 3]), { masks: new Set(), clippers: new Set([2]), advances }).keys()], [1]);
  // Des milliers de liens sous des milliers de textes se comptent aussi.
  const page = { width: 1000, height: 1000, masks: new Set(), clippers: new Set(), advances: new Map(), unseen: 0, illegible: 0, marks: Array.from({ length: 5000 }, (_, op) => ({ kind: 'text', op, box: { x0: 100, y0: 100, x1: 200, y1: 110 }, alpha: 1, odd: false, blend: false, cut: false, text: 'a', x: 100 + op * 40 % 700, y: 110 + op % 80 * 9, angle: 0, size: 6, width: 5, color: '#000000', bold: false, italic: false, word: 5, open: true })) };
  const links = Array.from({ length: 2000 }, () => ({ box: { x0: 0, y0: 0, x1: 1000, y1: 1000 }, url: 'https://exemple.test/' }));
  let next = 0;
  assert.throws(() => rebuild(page, { id: () => `l${next += 1}`, links, comparisons: 1_000_000 }), TooComplexPage);
  // Un grand tableau honnête, plein d’images dispersées, passe.
  const busy = await draw(sheet => { for (let index = 0; index < 600; index += 1) sheet.image(index % 40 * 40, Math.floor(index / 40) * 60, 14, 14); for (let index = 0; index < 3000; index += 1) sheet.note(index % 60 * 26, Math.floor(index / 60) * 19 + 15, '#ffe27a', ['a'], { side: 12, size: 4, shadow: false }); });
  assert.equal(busy.counts.sticky, 3000);
  assert.equal(new Set(busy.leftovers.flatMap(({ ops }) => ops)).size, 600);
  // Des blocs jamais refermés, lus directement : dans la page, pdf.js les suit dans un fil à part, que le délai arrête.
  assert.throws(() => readMarks({ fnArray: new Uint8Array(400_000).fill(pdfOps.save), argsArray: [] }, { width: 100, height: 100, transform: [1, 0, 0, 1, 0, 0], font: () => undefined }), TooComplexPage);
  const started = performance.now();
  assert.equal(notesFromCsv(`${'a,'.repeat(1_000_000)}\n${'b,'.repeat(1000)}\n`, String), undefined);
  assert.ok(performance.now() - started < 5000);
});

test('grammaire d’un export réel, décrite sans son contenu : arbre d’objets, boîtes de texte et opacités', async () => {
  const page = await read(retrospectiveBoard().file());
  const named = text => page.objects.find(object => object.text === text);
  const { sticky, shape, text, line, area, frozen, shadow, faint } = page.counts;
  assert.deepEqual({ sticky, shape, text, line, area, frozen, shadow, faint }, { sticky: 5, shape: 9, text: 4, line: 2, area: 2, frozen: 1, shadow: 1, faint: 0 });
  assert.deepEqual([page.leftovers[0].ops.length, page.counts.unseen, named('Carré').type, named('Large').type, named('Un bandeau').type], [2, 0, 'sticky', 'sticky', 'rect']);
  assert.equal(page.objects.filter(({ type, w, h, text }) => type === 'sticky' && w === 230 && h === 138 && !text).length, 1);
  assert.equal(page.width, 4000);
  const [outer, inner] = page.objects.filter(({ type }) => type === 'frame');
  assert.deepEqual([outer.text, outer.fill, outer.stroke, outer.strokeWidth, inner.frameParentId], ['Ce qui a marché', '#e8f0fe33', '#5b7cfa', 3, outer.id]);
  const long = named('Une idée assez longue pour tenir sur deux lignes');
  assert.deepEqual([long.type, long.x, long.y, long.w, long.h, long.fontSize, long.textAlign, long.frameParentId], ['rect', 140, 480, 300, 200, 26, 'center', outer.id]);
  assert.equal(long.shape, 'rectangle');
  assert.equal(named('Oui\nNon').fill, '#a9e8c1');
  assert.equal(named('Mot gras').frameParentId, inner.id);
  assert.deepEqual(page.formats.find(({ objectId }) => objectId === named('Mot gras').id).format.label.runs, [{ start: 4, end: 8, bold: true }]);
  assert.equal(named('Départ').shape, 'rounded-rectangle');
  assert.deepEqual([named('Sans fond').fill, named('Sans fond').stroke], ['#00000000', '#d33333']);
  assert.deepEqual([named('Sans bord').fill, named('Sans bord').strokeWidth ?? 0], ['#ffd4a8', 0]);
  assert.ok(Math.abs(named('Penché').rotation - 15) < 0.1);
  assert.deepEqual([named('Bilan').fontSize, named('Bilan').textAlign], [216, 'left']);
  assert.equal(named('Un texte libre qui passe à la ligne tout seul.\nPuis un vrai retour.').w, 460);
  // Plus épais que le plus gros trait du tableau : une bande, à sa largeur.
  assert.deepEqual(middleOf(page.objects.find(({ w, h }) => w === 48 && h === 900)), [1800, 850]);
  for (const { op: _, ...object } of page.objects) assert.doesNotThrow(() => boardObjectInput(object));
});

test('écarts vus sur un export réel : carte à deux tailles, trait sans longueur', async () => {
  const page = await read(denseBoard().file());
  const card = page.objects.find(({ w, h }) => w === 530 && h === 330);
  assert.deepEqual([card.type, card.text], ['rect', undefined]);
  assert.deepEqual(['Total', '42'].map(text => page.objects.find(object => object.text === text)).map(({ type, fontSize }) => [type, fontSize]), [['text', 24], ['text', 216]]);
  assert.deepEqual([page.counts.line, page.leftovers.length, page.counts.unseen], [0, 0, 0]);
  // Avec des bouts ronds, le même trait est un point : il se voit, donc il reste.
  const dot = await draw(sheet => sheet.write('1 J 6 w 0 0 0 RG 300 300 m 300 300 l S'));
  assert.equal(dot.counts.line, 1);
});

test('nom du tableau : le titre, sans la date que Mural ajoute', () => {
  for (const [file, title] of [['Bilan_de_mars_2026-12-31_10-20-30.pdf', 'Bilan de mars'], ['Bilan_de_mars_2026-12-31_10-20-30 (1).pdf', 'Bilan de mars'], ['Plan 2027_v2.pdf', 'Plan 2027_v2'],
    ['mon_plan.pdf', 'mon plan'], ['_2026-12-31_10-20-30.pdf', ''], ['Réunion 2026-12-31.pdf', 'Réunion 2026-12-31'], ['\u202egnp.pdf', 'gnp']]) assert.equal(boardTitle(file), title, file);
});

test('chinois : une ligne coupée par la largeur se rejoint sans espace', async () => {
  const line = (text, v, u1) => ({ angle: 0, size: 16, u0: 0, u1, v, op: v, pieces: [{ text, bold: false, italic: false, color: '#000000' }], word: u1, open: true, alpha: 1 });
  assert.equal(writeBlock([line('我们准备下一次', 0, 112), line('会议', 20, 32)], 116).text, '我们准备下一次会议');
  assert.equal(writeBlock([line('Nous préparons la', 0, 112), line('réunion', 20, 50)], 116).text, 'Nous préparons la réunion');
});

test('images posées, tournées et rognées, flèches entre formes, objets et textes inclinés : chacun à sa place et dans sa zone', async () => {
  const page = await read(mixedBoard().file());
  const { sticky, shape, text, line, area, picture, frozen, unseen, cutText } = page.counts;
  assert.deepEqual({ sticky, shape, text, line, area, picture, frozen, unseen, cutText }, { sticky: 3, shape: 3, text: 3, line: 3, area: 1, picture: 4, frozen: 0, unseen: 0, cutText: 0 });
  const named = text => page.objects.find(object => object.text === text), zone = page.objects.find(({ type }) => type === 'frame');
  const links = page.objects.filter(({ type }) => type === 'connector').map(({ fromId, toId, lineStartArrow, lineEndArrow }) => [fromId, toId, lineStartArrow, lineEndArrow]);
  assert.deepEqual(links, [['Départ', 'Arrivée'], ['Étape 1', 'Étape 2'], ['Étape 2', 'Étape 3']].map(([from, to]) => [named(from).id, named(to).id, 'none', 'arrow']));
  const boxes = page.leftovers.map(({ box: { x0, y0, x1, y1 }, parent }) => [...[x0, y0, x1 - x0, y1 - y0].map(Math.round), parent === zone.id]);
  assert.deepEqual(boxes, [[1100, 300, 320, 240, true], [1518, 300, 383, 335, true], [3700, 250, 300, 200, false], [3600, 800, 300, 300, false]]);
  assert.deepEqual(['Penché\ndeux lignes', 'Un titre incliné', 'À la verticale'].map(name => Math.round(named(name).rotation)), [-12, 30, -90]);
});

test('une image ne rejoue que les blocs qui la dessinent ou la découpent', () => {
  const { save: q, restore: Q, transform: cm, showText: Tj, paintImageXObject: Do, beginGroup, endGroup } = pdfOps, listOf = fnArray => ({ fnArray, argsArray: fnArray.map(() => []) });
  const list = listOf([cm, q, cm, Tj, Q, q, q, Do, Q, Tj, Q, q, Tj, Q, cm]);
  const played = needed => { const useful = onlyBlocksWith(wholeBlocks(list), needed); return list.fnArray.flatMap((_, index) => useful(index) ? [index] : []); };
  assert.deepEqual(played([7]), [0, 5, 6, 7, 8, 9, 10, 14]);
  assert.deepEqual(played([3, 12]), [0, 1, 2, 3, 4, 11, 12, 13, 14]);
  // Un calque ouvert dans un bloc et fermé dehors cacherait la suite si l’un des deux était sauté ; deux lectures du même rang ne changent rien.
  const { beginMarkedContentProps: BDC, endMarkedContent: EMC } = pdfOps;
  assert.equal(wholeBlocks(listOf([BDC, q, EMC, Q, Do])).size, 0);
  assert.deepEqual([...wholeBlocks(listOf([q, BDC, EMC, Q, Do]))], [[0, 3]]);
  const twice = onlyBlocksWith(wholeBlocks(list), [7]);
  assert.deepEqual([0, 1, 1, 2, 5, 5, 6].map(twice), [true, false, false, false, true, true, true]);
  // Des blocs mal emboîtés ne disent plus ce qu’ils rendent : tout se rejoue.
  assert.equal(wholeBlocks(listOf([q, beginGroup, Q, endGroup])).size, 0);
});

test('formes peintes deux fois, icônes, libellés voisins, titres, liens partiels et lignes centrées décalées', async () => {
  const board = iconsBoard(), links = board.links.map(({ x, y, w, h, url }) => ({ box: { x0: x, y0: y, x1: x + w, y1: y + h }, url }));
  const page = await read(board.file(), { links });
  const named = text => page.objects.filter(object => object.text === text), only = text => { const found = named(text); assert.equal(found.length, 1, text); return found[0]; };
  // Le second passage ne fait pas un second objet ; deux notes vraiment posées l’une sur l’autre restent deux.
  for (let index = 0; index < 6; index += 1) assert.equal(page.objects.filter(({ x, y }) => x === 100 + index * 320 && y === 100).length, 1);
  assert.equal(page.objects.filter(({ x, y }) => x === 2100 && y === 100).length, 1);
  assert.deepEqual([only('Dessous').x, only('Dessus').x, page.objects.filter(({ type, x }) => type === 'sticky' && x === 2900).length], [2600, 2600, 2]);
  assert.equal(page.counts.unseen, 0);
  // Une icône, une image, que ses tracés partagent un bloc ou une découpe, et dans tout ordre ; son libellé à part. Une forme seule sous sa découpe reste modifiable.
  assert.deepEqual(page.leftovers.map(({ ops }) => ops.length), [2, 2, 2, 2, 2, 2, 2]);
  assert.equal(page.objects.filter(({ type, x, w, h }) => type === 'rect' && x === 1000 && w === 24 && h === 30).length, 1);
  assert.equal(page.objects.some(({ type }) => type === 'ellipse'), false);
  for (const word of ['Nord', 'Sud', 'Est']) assert.equal(only(word).type, 'text');
  assert.deepEqual(page.objects.filter(({ type }) => type === 'frame').map(({ text }) => text), ['Grand titre', 'Petit titre']);
  // Le lien reste sur ses mots ; un texte qui y mène en entier le porte lui-même.
  const note = only('Voir le guide\navant lundi');
  assert.equal(note.linkUrl, undefined);
  assert.deepEqual(page.formats.find(({ objectId }) => objectId === note.id).format.label.runs, [{ start: 0, end: 13, link: 'https://exemple.test/guide' }]);
  // Peint après les autres lignes, dans un sous-bloc, le lien reprend sa place au début du post-it.
  const late = only('Le guide - à lire\navant la réunion\nde jeudi');
  assert.equal(late.type, 'sticky');
  assert.ok(page.formats.find(({ objectId }) => objectId === late.id).format.label.runs.some(run => run.start === 0 && run.end === 8 && run.link === 'https://exemple.test/lire'));
  assert.equal(only('Tout mène au site').linkUrl, 'https://exemple.test/site');
  assert.equal(only('Alpha beta -\ngamma delta epsilon\nzeta').textAlign, 'center');
});
