import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { boardBackgrounds } from '../../src/board-background.ts';
import { projectBoardRichTextLine } from '../../src/board-rich-text-layout.ts';
import { boardStylePatch, copyBoardObjectStyle } from '../../src/board-style-clipboard.ts';
import { automaticPassageInk, colorContrast, frameTitleColor, hasAutomaticInk, labelInkAppearance, overlaidColor, paintedAreas, paperUnder, textStyle } from '../../src/canvas-object-style.ts';
import { layoutTable } from '../../src/table-style.ts';

// Node lit les sources sans l’extension que Vite ajoute.
const hook = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    return next(`${specifier}.ts`, context);
  }
} });
const { colorGrid } = await import('../../src/color-grid.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { searchScene } = await import('../../src/board-panels/search-filters.ts');
hook.deregister();

const note = fields => ({ id: 'note', type: 'sticky', text: 'Idée', x: 0, y: 0, w: 160, h: 160, ...fields });
const papers = [...colorGrid.map(({ value }) => value), '#33404b', '#808080', '#767676', '#abc'];
for (let step = 0; step < 216; step++) {
  papers.push(`#${[step % 6, Math.floor(step / 6) % 6, Math.floor(step / 36)].map(level => (level * 51).toString(16).padStart(2, '0')).join('')}`);
}

test('sur tout papier, plein ou translucide, l’encre automatique atteint 4,5 sur chaque fond de tableau', () => {
  for (const { surface } of Object.values(boardBackgrounds)) for (const paper of papers) {
    const plain = overlaidColor(paper);
    for (const alpha of ['', '00', '33', '80', 'cc', 'f2']) {
      const fill = `${plain}${alpha}`;
      for (const object of [note({ fill }), note({ fill, textColor: '#29263d' }), note({ type: 'rect', fill }), note({ type: 'ellipse', fill }), note({ type: 'card', fill })]) {
        const { textColor } = textStyle(object, false, surface);
        const contrast = colorContrast(textColor, overlaidColor(fill, surface));
        assert(contrast >= 4.5, `${object.type} ${fill} sur ${surface} : ${textColor}, ${contrast}`);
      }
    }
  }
});

test('le post-it bleu nuit s’écrit en blanc, le clair garde l’encre d’origine, l’entre-deux passe au noir', () => {
  assert.equal(textStyle(note({ fill: '#33404b' })).textColor, '#ffffff');
  assert.equal(textStyle(note({ color: '#33404b' })).textColor, '#ffffff');
  assert.equal(textStyle(note({ fill: 'rgba(27, 30, 40, .92)' })).textColor, '#ffffff');
  assert.equal(textStyle(note({ fill: 'rgb(255, 241, 165)' })).textColor, '#29263d');
  assert.equal(textStyle(note({})).textColor, '#29263d');
  assert.equal(textStyle(note({ fill: '#7f7f7f' })).textColor, '#000000');
  assert.equal(textStyle(note({ type: 'rect', fill: '#17242b' })).textColor, '#ffffff');
});

test('l’encre écrite par l’application suit le papier, une couleur choisie reste', () => {
  for (const textColor of [undefined, '#29263d', '#29263D', '#25313f']) assert(hasAutomaticInk(note({ textColor })), textColor);
  assert.equal(textStyle(note({ fill: '#33404b', textColor: '#25313f' })).textColor, '#ffffff');
  for (const textColor of ['#d9413b', '#ffffff', '#33404b']) {
    assert.equal(textStyle(note({ fill: '#33404b', textColor })).textColor, textColor);
    assert.equal(textStyle(note({ textColor })).textColor, textColor);
  }
});

test('un texte sur le tableau et un titre de zone suivent ce qu’il y a dessous', () => {
  const text = fields => labelInkAppearance(note({ type: 'text', ...fields }), boardBackgrounds.night).foreground;
  assert.equal(text({}), '#f2f6fc');
  assert.equal(text({ textColor: '#29263d' }), '#f2f6fc');
  // Une annulation écrit l’encre du fond sombre : le tableau peut ensuite s’éclaircir.
  assert.equal(labelInkAppearance(note({ type: 'text', textColor: '#f2f6fc' }), boardBackgrounds.white).foreground, '#29263d');
  assert.equal(text({ textColor: '#d9413b' }), '#d9413b');
  assert.equal(text({ color: '#d9413b' }), '#d9413b');
  const frame = fields => note({ type: 'frame', shape: 'rectangle', w: 600, h: 400, ...fields });
  for (const { surface } of Object.values(boardBackgrounds)) for (const fill of [undefined, '#17242b80', '#33404b', '#ffd16640', '#ffffff33']) {
    const ink = frameTitleColor(frame({ fill }), surface);
    assert(colorContrast(ink, overlaidColor(fill ?? '#ffffffc9', surface)) >= 4.5, `${fill} sur ${surface} : ${ink}`);
  }
});

test('un passage remis en « Automatique » suit le papier, même dans un libellé d’une autre couleur', () => {
  const label = { basis: 'ab', runs: [{ start: 0, end: 1, color: '#29263d' }] };
  const ink = object => {
    const { textColor } = textStyle(object);
    return projectBoardRichTextLine('ab', label, { start: 0, end: 2 }, { fontSize: 16, fontWeight: 550, normalWeight: 550, fontStyle: 'normal',
      textColor, automaticColor: automaticPassageInk(object, textColor) }, text => text.length).segments.map(({ style }) => style.color);
  };
  assert.deepEqual(ink(note({ fill: '#33404b' })), ['#ffffff']);
  assert.deepEqual(ink(note({ fill: '#33404b', textColor: '#ffbcc6' })), ['#ffffff', '#ffbcc6']);
  assert.deepEqual(ink(note({ textColor: '#d9413b' })), ['#29263d', '#d9413b']);
});

test('un texte ou un papier translucide lit la zone posée dessous', () => {
  const area = (id, fill, extra) => note({ id, type: 'frame', fill, x: -100, y: -100, w: 600, h: 400, ...extra });
  const text = note({ type: 'text' });
  const ink = (object, objects, paper) => labelInkAppearance(object, paperUnder(object, paintedAreas(objects), paper)).foreground;
  assert.equal(ink(text, [area('a')], boardBackgrounds.night), '#29263d', 'zone claire sur un tableau sombre');
  assert.equal(ink(text, [area('a', '#17242b')], boardBackgrounds.white), '#ffffff', 'zone sombre sur un tableau clair');
  assert.equal(ink(note({ fill: '#ffffff33' }), [area('a', '#17242b')], boardBackgrounds.white), '#ffffff');
  assert.equal(ink(text, [area('a', '#17242b', { x: 5_000 })], boardBackgrounds.white), '#29263d', 'une zone ailleurs ne compte pas');
  assert.equal(ink(text, [area('a', '#17242b', { opacity: 0 })], boardBackgrounds.white), '#29263d');
  assert.equal(automaticPassageInk({ ...text, textColor: '#d9413b' }, '#d9413b', boardBackgrounds.night), '#f2f6fc');
  const table = note({ type: 'table', text: 'A', fill: '#00000000' });
  assert(layoutTable(table, { x: 0, y: 0, width: 160, height: 160 }, boardBackgrounds.night.surface).cells.every(({ look }) => look.color === '#ffffff'));
});

test('copiée, l’encre automatique le reste', () => {
  const dark = note({ fill: '#33404b' });
  assert.equal(copyBoardObjectStyle(dark).textColor, '#29263d');
  assert.equal(boardStylePatch(copyBoardObjectStyle(dark), note({ fill: '#33404b', textColor: '#29263d' }))?.textColor, undefined);
  assert.equal(textStyle({ ...note({ fill: '#33404b' }), ...boardStylePatch(copyBoardObjectStyle(note({ fill: '#ffd166' })), dark) }).textColor, '#29263d');
});

test('une cellule colorée porte l’encre qui s’y lit, et l’export SVG la même que le canevas', async () => {
  const table = note({ type: 'table', text: 'A\tB', w: 320, h: 80 });
  const { cells } = layoutTable({ ...table, fill: '#33404b' }, { x: 0, y: 0, width: 320, height: 80 });
  assert(cells.length && cells.every(({ look }) => look.color === '#ffffff'));
  assert(layoutTable(table, { x: 0, y: 0, width: 320, height: 80 }).cells.every(({ look }) => look.color === undefined));
  for (const type of ['sticky', 'rect']) {
    const svg = await renderBoardSvg([note({ type, fill: '#33404b' })]).text();
    assert.match(svg, /<text[^>]*fill="#ffffff"/u, type);
    assert.doesNotMatch(svg, /<text[^>]*fill="#29263d"/u, type);
  }
});

test('un titre écrit au-dessus de sa zone, et un texte sans fond, se lisent sur la zone qui les porte', () => {
  // Contraste calculé ici, sans les fonctions essayées.
  const light = hex => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, channel) => sum + value * [0.2126, 0.7152, 0.0722][channel], 0);
  const contrast = (first, second) => { const [low, high] = [light(first), light(second)].sort((a, b) => a - b); return (high + 0.05) / (low + 0.05); };
  const title = note({ id: 'titre', type: 'frame', x: 0, y: 0, w: 200, h: 200 });
  const text = note({ type: 'text' });
  for (const { surface, ink } of Object.values(boardBackgrounds)) for (const fill of papers.filter(paper => paper.length === 7)) {
    const around = note({ id: 'autour', type: 'frame', x: -300, y: -300, w: 900, h: 900, fill });
    for (const object of [title, text]) {
      const { foreground } = labelInkAppearance(object, paperUnder(object, paintedAreas([around, object]), { surface, ink }));
      assert(contrast(foreground, fill) >= 4.5, `${object.type} sur ${fill} : ${foreground}`);
    }
  }
});

test('exporté sans la zone qui le porte, un texte se lit sur le fond blanc de l’image', async () => {
  const area = note({ id: 'zone', type: 'frame', fill: '#17242b', x: -100, y: -100, w: 600, h: 400 });
  const text = note({ type: 'text' });
  const inks = async objects => [...(await renderBoardSvg(objects, { referenceScene: [area, text] }).text()).matchAll(/<text[^>]*fill="(#[\da-f]+)"[^>]*>(?:<[^>]*>)*Idée/gu)].map(match => match[1]);
  assert.equal((await inks([text])).at(-1), '#29263d');
  assert.equal((await inks([area, text])).at(-1), '#ffffff');
});

test('la recherche par couleur classe un texte selon l’encre qui se voit', () => {
  const area = note({ id: 'zone', type: 'frame', fill: '#17242b', x: -100, y: -100, w: 600, h: 400 });
  const text = note({ type: 'text' });
  const scene = searchScene({ objects: [area, text], background: 'white', linkedCopyIds: new Set(), syncedCopies: new Map() });
  assert.deepEqual([...scene.colors(text, 'ink')], ['#ffffff']);
});
