import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachmentFormat, refusedAttachmentName, tidyAttachmentName } from '../../server/attachment-kinds.mjs';
import { inspectAttachment } from '../../server/attachment-signatures.mjs';
import { attachmentName } from '../../server/board-attachments.mjs';
import { fileTileLayout, knowFiles, knowTiles, reattachTiles, sideBySide } from '../../src/files/file-tiles.ts';

const ooxml = kind => `application/vnd.openxmlformats-officedocument.${kind}`;

/** Archive sans compression : assez pour l’annuaire, seul lu par le serveur. */
function zip(entries) {
  const locals = [];
  const directory = [];
  let offset = 0;
  for (const [name, text = ''] of entries) {
    const label = Buffer.from(name);
    const body = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(label.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(label.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, label, body);
    directory.push(central, label);
    offset += 30 + label.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}

test('an office document is recognised by its parts, and refused with macros', () => {
  const word = [['[Content_Types].xml'], ['word/document.xml', 'texte']];
  const type = ooxml('wordprocessingml.document');
  assert.equal(inspectAttachment(zip(word), type), 'valid');
  assert.equal(inspectAttachment(zip(word), ooxml('spreadsheetml.sheet')), 'mismatch');
  for (const part of ['word/vbaProject.bin', 'WORD\\VBAPROJECT.BIN', 'word/vbaData.xml', 'word/activeX/activeX1.bin']) {
    assert.equal(inspectAttachment(zip([...word, [part]]), type), 'macros', part);
  }
  assert.equal(inspectAttachment(zip([['[Content_Types].xml'], ['xl/workbook.xml'], ['xl/macrosheets/sheet1.xml']]), ooxml('spreadsheetml.sheet')), 'macros');
  const whole = zip(word);
  for (const broken of [whole.subarray(0, -1), whole.subarray(4), Buffer.concat([Buffer.from('MZ'), whole]), Buffer.concat([whole, Buffer.from('x')]), Buffer.from('PK\x03\x04')]) {
    assert.equal(inspectAttachment(broken, type), 'mismatch');
    assert.equal(inspectAttachment(broken, 'application/zip'), 'mismatch');
  }
  assert.equal(inspectAttachment(whole, 'application/zip'), 'valid');
  // Un annuaire qui ment sur ses tailles ne fait pas lire hors du fichier.
  const lying = Buffer.from(whole);
  lying.writeUInt16LE(0xfffe, lying.length - 22 + 10);
  lying.writeUInt16LE(0xfffe, lying.length - 22 + 8);
  assert.equal(inspectAttachment(lying, type), 'mismatch');
  // Ni un compte trop petit, ni un annuaire leurre placé avant le vrai, ne cachent des macros.
  const armed = zip([...word, ['word/vbaProject.bin']]);
  const short = Buffer.from(armed);
  short.writeUInt16LE(2, short.length - 22 + 8);
  short.writeUInt16LE(2, short.length - 22 + 10);
  assert.equal(inspectAttachment(short, type), 'mismatch');
  const end = whole.length - 22;
  const start = whole.readUInt32LE(end + 16);
  const decoy = Buffer.concat([whole.subarray(0, end), whole.subarray(start, end), whole.subarray(end)]);
  assert.equal(inspectAttachment(decoy, type), 'mismatch');
  // Le même document renommé en archive reste refusé.
  assert.equal(inspectAttachment(armed, 'application/zip'), 'macros');
});

test('an OpenDocument file names its own type and carries no script', () => {
  const type = 'application/vnd.oasis.opendocument.text';
  const parts = [['mimetype', type], ['content.xml', '<a/>']];
  assert.equal(inspectAttachment(zip(parts), type), 'valid');
  assert.equal(inspectAttachment(zip(parts), 'application/vnd.oasis.opendocument.spreadsheet'), 'mismatch');
  assert.equal(inspectAttachment(zip([['content.xml'], ['mimetype', type]]), type), 'mismatch');
  for (const part of ['Basic/Standard/Module1.xml', 'Object 1/Basic/Standard/Module1.xml']) assert.equal(inspectAttachment(zip([...parts, [part]]), type), 'macros');
});

test('sounds are recognised by their content', () => {
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);
  assert.equal(inspectAttachment(wav, 'audio/wav'), 'valid');
  assert.equal(inspectAttachment(wav, 'image/webp'), 'mismatch');
  assert.equal(inspectAttachment(Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]), 'audio/mpeg'), 'valid');
  assert.equal(inspectAttachment(Buffer.from([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0]), 'audio/mpeg'), 'valid');
  assert.equal(inspectAttachment(Buffer.from('MZ une fausse chanson'), 'audio/mpeg'), 'mismatch');
  const m4a = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypM4A '), Buffer.alloc(4)]);
  assert.equal(inspectAttachment(m4a, 'audio/mp4'), 'valid');
  assert.equal(inspectAttachment(m4a, 'video/mp4'), 'mismatch');
  // Renommer un fichier ne change pas sa famille.
  const track = kind => Buffer.concat([Buffer.from([0, 0, 0, 33]), Buffer.from('hdlr'), Buffer.alloc(8), Buffer.from(kind), Buffer.alloc(13)]);
  assert.equal(inspectAttachment(Buffer.concat([m4a, track('soun')]), 'audio/mp4'), 'valid');
  assert.equal(inspectAttachment(Buffer.concat([m4a, track('soun'), track('vide')]), 'audio/mp4'), 'mismatch');
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypM4A '), Buffer.alloc(4), Buffer.from('mp42')]);
  assert.equal(inspectAttachment(Buffer.concat([mp4, track('soun')]), 'video/mp4'), 'mismatch');
  assert.equal(inspectAttachment(Buffer.concat([mp4, track('soun'), track('vide')]), 'video/mp4'), 'valid');
  for (const disguised of ['%PDF-1.4', '\n%PDF-1.7', 'mots %PDF-2.0']) assert.equal(inspectAttachment(Buffer.from(disguised), 'text/plain'), 'mismatch');
  assert.equal(inspectAttachment(Buffer.from('Un fichier commence par %PDF- puis un numéro.'), 'text/plain'), 'valid');
});

test('each refusal says why, and what to do', () => {
  for (const name of ['programme.exe', 'page.html', 'script.js', 'dessin.svg', 'sans extension']) assert.match(String(refusedAttachmentName(name)), /refusé/u, name);
  assert.match(String(refusedAttachmentName('Bilan.XLSM')), /macros/u);
  assert.match(String(refusedAttachmentName('Lettre.doc')), /\.docx/u);
  assert.equal(refusedAttachmentName('Lettre.docx'), undefined);
});

test('a name from any computer becomes one the server accepts, its extension kept', () => {
  assert.equal(tidyAttachmentName('Compte rendu : juin ?.pdf'), 'Compte rendu - juin -.pdf');
  for (const name of [`${'a'.repeat(200)}.pdf`, `${'é'.repeat(200)}.docx`, `${'😀'.repeat(90)}.zip`, 'CON.txt', '.md', 'fin \u202egnp.pdf', '\ud800.csv']) {
    const tidy = tidyAttachmentName(name);
    assert.equal(attachmentName(tidy), tidy, name);
    assert.equal(attachmentFormat(tidy)?.mediaType, attachmentFormat(name)?.mediaType);
  }
});

test('a long name keeps its two ends inside the tile', () => {
  const measure = (text, size) => Array.from(text).length * size * 0.5;
  const tile = { id: 't', type: 'video', attachmentId: '6f1f0e8e-1111-4111-8111-111111111111', x: 0, y: 0, w: 280, h: 96, text: `Compte rendu ${'détaillé '.repeat(12)}final.docx` };
  const { lines, badge } = fileTileLayout(tile, measure);
  assert.equal(lines.length, 3);
  assert.match(lines[1].text, /…nal\.docx$|…al\.docx$/u);
  for (const line of lines) assert.ok(line.x + measure(line.text, line.size) <= 280, line.text);
  assert.equal(badge.text, 'DOCX');
  assert.equal(fileTileLayout({ ...tile, attachmentId: null }, measure).lines.at(-1).text, 'Fichier non disponible ici');
  // Une tuile plus récente que la liste n’est pas dite absente ; un fichier retiré, si.
  const detail = () => fileTileLayout(tile, measure).lines.at(-1).text;
  knowFiles([]);
  assert.equal(detail(), 'Word');
  knowFiles([], [tile.attachmentId]);
  assert.equal(detail(), 'Fichier absent du tableau');
  knowFiles(undefined);
});

test('files dropped together sit side by side without overlap', () => {
  const placed = sideBySide(Array.from({ length: 7 }, (_, index) => index % 2 ? { w: 280, h: 96 } : { w: 240, h: 324 }), { x: 100, y: 100 });
  assert.deepEqual([placed[0].x, placed[0].y], [-20, -62]);
  for (const [index, a] of placed.entries()) for (const b of placed.slice(index + 1)) {
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }
});

test('a pasted tile finds its file on its own board only, and a lost file is reported', () => {
  const tile = { id: 'source', type: 'video', attachmentId: 'file', x: 0, y: 0, w: 280, h: 96, text: 'Plan.pdf' };
  const copy = { ...tile, id: 'copy', attachmentId: null };
  knowTiles([tile]);
  knowFiles([{ id: 'file', name: 'Plan.pdf', byteLength: 4, mediaType: 'application/pdf', version: 1 }]);
  assert.deepEqual(reattachTiles([copy], () => 'source'), { objects: [{ ...copy, attachmentId: 'file' }], lost: false });
  assert.deepEqual(reattachTiles([copy], () => 'ailleurs'), { objects: [copy], lost: true });
  knowFiles([]);
  assert.equal(reattachTiles([copy], () => 'source').lost, true);
  knowFiles(undefined);
  assert.equal(reattachTiles([{ ...copy, type: 'sticky' }], () => 'source').lost, false);
});
