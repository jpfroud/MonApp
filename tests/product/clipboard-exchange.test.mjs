import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(specifier + '.ts', context); throw error; }
} });
const { readClipboardScene, matchesClipboardScene, writeClipboardScene } = await import('../../src/clipboard.ts');
const { clipboardCode, clipboardTags, dressClipboard } = await import('../../src/clipboard-exchange.ts');
const { pastedTagChanges } = await import('../../src/board-tags.ts');

const note = { id: 'note-1', type: 'sticky', text: '<b>"Été"\u00a0& =1', x: 0, y: 0, w: 150, h: 150, color: '#ffe16b', tags: ['Budget'] };
const tags = [{ label: 'Budget', color: '#aa3300' }];
function transfer(entries = []) {
  const values = new Map(entries);
  return { getData: type => values.get(type) ?? '', setData: (type, value) => { values.set(type, value); }, values };
}
function copied() {
  const data = transfer();
  const encoded = writeClipboardScene(data, { objects: [note], textFormats: [] });
  dressClipboard(data, encoded, [note], tags);
  return { data, encoded };
}

test('another application reads text, and Canevif finds its objects in each representation', () => {
  const { data, encoded } = copied();
  assert.equal(data.getData('text/plain'), note.text);
  const html = data.getData('text/html');
  assert.ok(html.endsWith('<p>&lt;b&gt;&quot;Été&quot;&#160;&amp; =1</p>'));
  const other = transfer([['text/html', '<html><body>\r\n<!--StartFragment-->' + html.replaceAll('&#160;', '&nbsp;') + '<!--EndFragment-->\r\n</body></html>']]);
  for (const source of [data, other]) {
    const code = clipboardCode(source);
    assert.equal(code, encoded);
    assert.equal(matchesClipboardScene(source, encoded, code), true);
    assert.deepEqual(readClipboardScene(source, code).objects, [note]);
    assert.deepEqual(clipboardTags(source), tags);
  }
  assert.equal(clipboardCode(transfer([['text/plain', encoded]])), encoded, 'Une copie faite par la version précédente se colle encore.');
});

test('invalid colors are ignored, and a paste only adds the colored tags the board does not know', () => {
  assert.deepEqual(clipboardTags(transfer([['application/x-canevif-tags', '[{"label":"A","color":"url(x)"}]']])), []);
  assert.deepEqual(clipboardTags(transfer([['application/x-canevif-tags', '{']])), []);
  const five = ['A', 'B', 'C', 'D', 'E'].map(label => ({ label, color: '#112233' }));
  const notes = [{ ...note, tags: ['A', 'B', 'C', 'D', 'E', 'Nue'] }, { ...note, id: 'note-2', tags: ['A'] }];
  const changes = pastedTagChanges([{ label: 'B', color: '#ffffff' }], [...five, { label: 'Nue' }, { label: 'Absente', color: '#112233' }], notes);
  assert.deepEqual(changes.map(({ note, change }) => [note.id, change.expected.length, change.next.map(({ label }) => label).join('')]), [['note-1', 0, 'ACDE']]);
  assert.deepEqual(pastedTagChanges([], five, notes).map(({ change }) => change.next.length), [4, 1]);
});

test('every object that carries words gives them, without its encoding', async () => {
  const { readableSelectionText } = await import('../../src/clipboard.ts');
  const { encodeBoardDocument } = await import('../../server/board-document.mjs');
  const { encodeBoardChart, blankBoardChart } = await import('../../server/board-chart.mjs');
  const { serializeTableText } = await import('../../src/table.ts');
  const at = (type, text, extra) => ({ id: type, type, text, x: 0, y: 0, w: 100, h: 100, ...extra });
  const code = at('code', 'let somme = 0;\n\t- somme;');
  assert.equal(readableSelectionText([code]), code.text);
  assert.equal(readableSelectionText([code, at('text', 'Suite', { y: 200 })]), "let somme = 0;\n'  - somme;\nSuite".replace("'  -", "' -"));
  assert.match(readableSelectionText([at('document', encodeBoardDocument({ title: 'Bilan', blocks: [{ id: 'a', kind: 'paragraph', text: 'Tout va bien' }] }))]), /^Bilan\nTout va bien$/u);
  assert.match(readableSelectionText([at('chart', encodeBoardChart({ ...blankBoardChart(), title: 'Ventes' }))]), /^Ventes/u);
  assert.equal(readableSelectionText([at('image', 'Légende')]), 'Légende');
  assert.equal(readableSelectionText([at('image', 'Cachée', { textColor: '#00000000' })]), '');
  assert.equal(readableSelectionText([at('connector', 'mène à'), at('pen', undefined)]), 'mène à');
  assert.equal(readableSelectionText([at('frame', 'Zone A', { y: -5 }), at('table', serializeTableText([['A', 'B'], ['1', '2']]))]).startsWith('Zone A\nA\tB'), true);
});
