import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { stickyTagLabel } from '../../server/sticky-tags.mjs';
import { textStyle } from '../../src/canvas-object-style.ts';
import { pasteBoardRichTextFragment } from '../../src/board-rich-text-fragment.ts';
import { changeBoardRichTextListWithKey, pasteBoardRichTextList } from '../../src/board-rich-text-list-edit.ts';
import { parseBoardRichTextMarkdownLine } from '../../src/board-rich-text-markdown.ts';
import { registersTag } from '../../src/board-tags.ts';
import { withFixedSigns } from '../../src/french-signs.ts';
import { fadeLongText } from '../../src/note-overflow.ts';
import { plainCanvasLines } from '../../src/plain-text-lines.ts';
import { shapeLabelArea, shapeLabelInset } from '../../src/shape-geometry.ts';
import { stickyTagChips } from '../../src/sticky-tag-badge.ts';
import { stickyTextLayout } from '../../src/sticky-text-layout.ts';

// Ces modules gardent les imports sans extension de Vite.
const hook = registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(/\/src\/.+\.ts$/u.test(context.parentURL ?? '') && /^\.{1,2}\/[\w/-]+$/u.test(specifier)
    ? `${specifier}.ts` : specifier, context),
});
const { textSearchPattern } = await import('../../src/board-find.ts');
const { findEmojis } = await import('../../src/emoji/emojis.ts');
hook.deregister();

const at = (start, end = start) => ({ start, end });
const bullets = (...starts) => starts.map(start => ({ start, kind: 'bullet', depth: 1 }));
const label = (basis, rest) => ({ version: 1, label: { basis, ...rest } });
const depths = result => result?.format?.label.list?.map(({ depth }) => depth);

test('une liste collée garde ses niveaux, quel que soit son retrait (A46)', () => {
  const paste = text => pasteBoardRichTextList('', null, at(0), text);
  assert.deepEqual(depths(paste('\t- un\n\t- deux')), [1, 1]);
  assert.deepEqual(depths(paste('- un\n    - deux\n        - trois')), [1, 2, 3]);
  assert.deepEqual(depths(paste('  1. un\n  2. deux')), [1, 1]);
  assert.deepEqual(paste('- un\n  - deux\n    - trois\n      - quatre'), { ok: false, reason: 'depth' });
});

test('les signes d’un nom de code ou d’un filtre de fichiers restent (A47)', () => {
  for (const text of ['__init__', '*.txt,*.log', '__init__.py et __main__', '(*.md) *.txt']) {
    assert.deepEqual(parseBoardRichTextMarkdownLine(text), { value: text, runs: [] });
  }
  assert.deepEqual(parseBoardRichTextMarkdownLine('__Bien vu__ *ici*').runs, [{ start: 0, end: 7, bold: true }, { start: 8, end: 11, italic: true }]);
});

test('un passage à puces se colle partout où un texte se colle (A17, A57, A78)', () => {
  const word = { version: 1, text: 'mot', format: label('mot', { list: bullets(0), runs: [{ start: 0, end: 3, bold: true }] }) };
  assert.deepEqual(pasteBoardRichTextFragment('ici  là', null, at(4), word), { ok: true, value: 'ici mot là', selection: at(7),
    format: label('ici mot là', { runs: [{ start: 4, end: 7, bold: true }] }) });
  // Dans un élément vide, la liste collée le remplace.
  const pair = { version: 1, text: 'x\ny', format: label('x\ny', { list: bullets(0, 2) }) };
  const empty = pasteBoardRichTextFragment('un\n', label('un\n', { list: bullets(0, 3) }), at(3), pair);
  assert.deepEqual([empty.value, empty.format.label.list], ['un\nx\ny', bullets(0, 3, 5)]);
  // Deux lignes au début d’un élément : sa puce reste devant la première.
  const styled = { version: 1, text: 'x\ny', format: label('x\ny', { runs: [{ start: 0, end: 1, bold: true }] }) };
  const split = pasteBoardRichTextFragment('un\ndeux', label('un\ndeux', { list: bullets(0, 3) }), at(3), styled);
  assert.deepEqual([split.value, split.format.label.list], ['un\nx\nydeux', bullets(0, 3)]);
});

test('Retour arrière au début d’une ligne en ôte la puce, et une liste pleine laisse écrire la suite (A73, A32)', () => {
  const format = label('un\ndeux', { list: bullets(0, 3) });
  const removed = changeBoardRichTextListWithKey('un\ndeux', format, at(3), 'Backspace');
  assert.deepEqual([removed.value, removed.format.label.list], ['un\ndeux', bullets(0)]);
  assert.equal(changeBoardRichTextListWithKey('un\ndeux', format, at(4), 'Backspace'), undefined);
  const full = Array.from({ length: 64 }, () => 'a').join('\n');
  const next = changeBoardRichTextListWithKey(full, label(full, { list: bullets(...Array.from({ length: 64 }, (_, index) => index * 2)) }), at(full.length), 'Enter');
  assert.equal(next.ok && next.full, true);
  assert.equal(next.value, `${full}\n`);
  assert.equal(next.format.label.list.length, 64);
  // Dix lignes remplacées : la liste a de nouveau de la place.
  const roomy = changeBoardRichTextListWithKey(full, label(full, { list: bullets(...Array.from({ length: 64 }, (_, index) => index * 2)) }), at(0, 20), 'Enter');
  assert.equal(roomy.full, undefined);
});

test('un mot courant rétrécit avant d’être coupé, une adresse se coupe toujours (K75)', () => {
  const note = { id: 'note', type: 'sticky', x: 0, y: 0, w: 160, h: 160 };
  for (const text of ['Accompagnement personnalisé', 'Internationalisation des équipes', 'Communication institutionnelle']) {
    const { lines } = stickyTextLayout({ ...note, id: text }, text);
    assert.deepEqual(lines.join(' ').split(' '), text.split(' '), text);
  }
  assert.ok(stickyTextLayout({ ...note, id: 'cité' }, 'Il a dit « Internationalisation des équipes » hier').lines.some(line => line.startsWith('« Inter')));
  const mixed = stickyTextLayout({ ...note, id: 'mixte' }, `Accompagnement https://example.test/${'a'.repeat(60)}`);
  assert.ok(mixed.lines.includes('Accompagnement'), mixed.lines.join('|'));
  assert.ok(mixed.size >= 9);
  const shape = { id: 'forme', type: 'rect', shape: 'rounded-rectangle', x: 0, y: 0, w: 84, h: 90, text: 'Accompagnement' };
  assert.ok(textStyle(shape).fontSize < 10 && textStyle(shape).fontSize >= 7);
  // Le japonais passe à la ligne entre deux signes : rien à rétrécir.
  assert.equal(textStyle({ ...shape, id: 'ja', text: '会議の議事録と次の予定表' }).fontSize, 17);
});

test('en taille « Auto », la dernière ligne d’une forme se voit entière (A62)', () => {
  for (const h of [60, 66, 72, 78, 84, 90, 96]) {
    const object = { id: 'forme', type: 'rect', shape: 'rounded-rectangle', x: 0, y: 0, w: 120, h, text: 'lundi\nmardi\nmercredi\njeudi' };
    const { fontSize, padding } = textStyle(object);
    const area = shapeLabelArea(object), inset = shapeLabelInset(area, padding) * 2;
    assert.ok(4 * fontSize * 1.35 <= area.box.h - inset + 0.01, `${h} : ${fontSize}`);
  }
});

test('les guillemets français restent avec leur mot, le thaï se coupe entre deux mots (A63, A37, A38)', () => {
  const wrap = (text, width) => plainCanvasLines(text, { width, height: 500 }, 10, value => [...value].length);
  assert.deepEqual(wrap('Il dit « oui » ici', 9), ['Il dit', '« oui »', 'ici']);
  assert.equal(withFixedSigns('« oui » ?'), '«\u00a0oui\u00a0»\u00a0?');
  assert.deepEqual(wrap('สวัสดีครับ', 7), ['สวัสดี', 'ครับ']);
  assert.deepEqual(wrap('pourrions-nous ici', 12), ['pourrions-', 'nous ici']);
  assert.deepEqual(wrap('extra\u00adordinaire', 8), ['extra-', 'ordinair', 'e']);
});

test('le fondu couvre le bas des lettres de la dernière ligne (A40)', () => {
  let filled;
  const context = { createLinearGradient: () => ({ addColorStop() {} }), save() {}, restore() {}, fillRect: (...area) => { filled = area; } };
  fadeLongText(context, { x: 0, y: 0, width: 100, height: 50 }, 2, 20, '#ffffff');
  assert.equal(filled[1] + filled[3], 50);
});

test('étiquettes : doublons invisibles, émojis entiers, place utilisée, couleur choisie (A10, A9, K78, A11)', () => {
  assert.equal(stickyTagLabel(' À  faire\u200b '), 'À faire');
  assert.equal(stickyTagLabel('👩‍💻 Équipe'), '👩‍💻 Équipe');
  assert.equal(stickyTagLabel('À  faire', true), 'À  faire', 'une ancienne étiquette se compare telle quelle');
  const note = tags => ({ id: 'note', type: 'sticky', text: '', x: 0, y: 0, w: 180, h: 180, tags });
  assert.deepEqual(stickyTagChips(note(['Oui', 'Non', 'Bof']))?.map(chip => chip.label), ['Oui', 'Non', 'Bof']);
  const [cut] = stickyTagChips(note(['👩‍👩‍👧‍👦'.repeat(2) + 'x'.repeat(8), 'b']), new Map([['b', '#000000']]));
  assert.doesNotMatch(cut.label, /\u200d…$/u);
  const held = { label: 'Urgent', color: '#d9413b' };
  assert.deepEqual(registersTag([held], { label: 'urgent', color: '#2f66e8' }, false), { expected: [held], next: [{ label: 'Urgent', color: '#2f66e8' }] });
  assert.equal(registersTag([held], { label: 'urgent' }, false), undefined);
});

test('« Remplacer » voit un accent écrit en un ou deux signes, et l’émoji se trouve sans trait d’union (A35, A22)', () => {
  const pattern = textSearchPattern('été', false, false);
  assert.ok(pattern.test('l’été') && pattern.test('l’ÉTÉ'.normalize('NFD')));
  assert.equal(textSearchPattern('et', false, false).test('été'.normalize('NFD')), false);
  assert.equal(textSearchPattern('pre', false, false).test('pré'.normalize('NFD')), false);
  assert.ok(textSearchPattern('a.b', false, false).test('a.b') && !textSearchPattern('a.b', false, false).test('axb'));
  const rainbow = [{ emojis: [{ emoji: '🌈', label: 'Arc-en-ciel', words: 'arc-en-ciel pluie' }] }];
  assert.equal(findEmojis('arc en ciel', rainbow).length, 1);
  assert.equal(findEmojis('arc-en', rainbow).length, 1);
});
