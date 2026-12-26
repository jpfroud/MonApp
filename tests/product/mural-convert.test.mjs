import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertMural, muralConversionLimits, muralReportText } from '../../server/mural/convert.mjs';
import { readMuralHtml } from '../../server/mural/html-text.mjs';
import { normalizeImportedObjects } from '../../server/board-batch-import-plan.mjs';
import { nameText } from '../../server/validation.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

// Réponses inventées, d’après la documentation publique : aucun contenu réel.
let rank = 0;
const widget = (type, id, fields = {}) => ({ id, type, x: 0, y: 0, width: 138, height: 138, rotation: 0, stackingOrder: ++rank, hidden: false,
  hideEditor: false, hideOwner: false, locked: false, lockedByFacilitator: false, createdOn: 1, createdBy: { id: 'p', firstName: 'Ada', lastName: 'Exemple' }, title: '', ...fields });
const noteStyle = { backgroundColor: '#FCFE7DFF', bold: false, italic: false, underline: false, strike: false, border: false, font: 'proxima-nova', fontSize: 23, textAlign: 'center' };
const shapeStyle = { ...noteStyle, backgroundColor: '#FFFFFF00', borderColor: '#000000FF', borderStyle: 'solid', borderWidth: 3, fontColor: '#112233FF' };
const areaStyle = { backgroundColor: '#FFFFFFFF', borderColor: '#AABBCCFF', borderStyle: 'dotted-spaced', borderWidth: 2, titleFontSize: 30 };
const arrow = { arrowType: 'orthogonal', tip: 'single', stackable: false, points: [{ x: 0, y: 0 }, { x: 40, y: 10 }, { x: 90, y: -20 }],
  style: { strokeColor: '#FF0000FF', strokeStyle: 'dashed', strokeWidth: 2 } };
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function example() {
  return {
    mural: { title: 'Atelier  inventé', backgroundColor: '#FFFFFFFF' },
    tags: [{ id: 't1', text: 'Priorité', backgroundColor: '#00FF00FF' }],
    votes: [{ title: 'Choix', results: [{ widgetId: 'note', totalVotes: 3, uniqueVoters: 2 }] }],
    widgets: [
      widget('sticky note', 'note', { parentId: 'inner', x: 5, y: 6, shape: 'circle', style: noteStyle, htmlText: '<b>Oui</b> &amp; non', text: 'Oui & non', tags: ['t1'], hyperlink: 'https://example.com/a', rotation: 350 }),
      widget('area', 'inner', { parentId: 'outer', x: 20, y: 30, width: 400, height: 300, title: 'Dedans', showTitle: false, layout: 'free', style: areaStyle }),
      widget('area', 'outer', { x: 100, y: 200, width: 900, height: 700, title: 'Dehors', showTitle: true, layout: 'column', style: areaStyle }),
      widget('shape', 'forme', { x: 1200, shape: 'cloud', text: 'Nuage', style: shapeStyle, locked: true }),
      widget('shape', 'rond', { x: 1200, y: 400, shape: 'ellipse', htmlText: '<i>Rond</i>', style: shapeStyle }),
      widget('text', 'texte', { x: 1500, height: undefined, fixedWidth: true, text: 'Titre\nsuite', style: { fontSize: 24, backgroundColor: '#FFFFFF00' } }),
      widget('arrow', 'lien', { ...arrow, x: 10, y: 50, startRefId: 'note', endRefId: 'forme', label: { format: { color: '#010203FF', fontSize: 12 }, labels: [{ text: 'mène à' }] } }),
      widget('arrow', 'libre', { ...arrow, x: 10, y: 50, tip: 'no tip', startRefId: 'absent' }),
      widget('image', 'photo', { x: 1800, url: 'https://images.example.com/x', naturalWidth: 1, naturalHeight: 1, showCaption: true, caption: 'Légende', description: 'Un pixel' }),
      widget('image', 'perdue', { x: 1800, y: 400 }),
      widget('icon', 'icone', { x: 2100, name: 'rocket', style: { color: '#123456FF' } }),
      widget('file', 'fichier', { x: 2100, y: 400, title: 'plan.pdf', url: 'https://files.example.com/secret?sig=abc' }),
      widget('comment', 'avis', { message: 'À revoir', replies: [{ created: 1, message: 'Fait', user: { alias: 'Visiteur' } }], referenceWidgetId: 'note' }),
      widget('table', 'tableau'),
      widget('sticky note', 'cachee', { invisible: true, text: 'Confidentiel' }),
      widget('sticky note', 'casse', { x: 'ici' }),
    ],
  };
}

test('un tableau Mural devient des objets modifiables, avec leur place, et le serveur accepte l’archive', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false });
  t.after(async () => { await app.close(); await database.close(); });
  const result = convertMural(example(), { images: new Map([['photo', { url: pixel }]]) });
  const at = id => result.scene.objects.find(object => object.id === `m-${id}`);

  assert.equal(result.name, 'Atelier inventé');
  assert.deepEqual([at('note').x, at('note').y, at('note').frameParentId, at('inner').frameParentId], [125, 236, 'm-inner', 'm-outer']);
  assert.deepEqual([at('note').shape, at('note').fill, at('note').rotation, at('note').linkUrl], ['ellipse', '#fcfe7d', -10, 'https://example.com/a']);
  assert.deepEqual(at('note').tags, ['Priorité']);
  assert.deepEqual(result.scene.stickyTags, [{ label: 'Priorité', color: '#00ff00' }]);
  assert.deepEqual(result.scene.textFormats, [{ objectId: 'm-note', format: { version: 1, label: { basis: 'Oui & non', runs: [{ start: 0, end: 3, bold: true }] } } },
    { objectId: 'm-rond', format: { version: 1, label: { basis: 'Rond', runs: [{ start: 0, end: 4, italic: true }] } } }]);
  assert.ok(at('outer').layer < at('inner').layer && at('inner').layer < at('note').layer);
  assert.deepEqual([at('outer').linePattern, at('inner').frameTitleHidden, at('forme').fill, at('forme').locked], ['dotted', true, '#00000000', true]);
  assert.deepEqual([at('rond').type, at('texte').h > 60], ['ellipse', true]);
  assert.deepEqual([at('lien').type, at('lien').fromId, at('lien').toId, at('lien').lineRoute, at('lien').text], ['connector', 'm-note', 'm-forme', 'elbow', 'mène à']);
  assert.deepEqual([at('libre').x, at('libre').y, at('libre').w, at('libre').h, at('libre').lineEndArrow], [10, 30, 90, 20, 'none']);
  assert.deepEqual(at('libre').points, [{ x: 0, y: 20 }, { x: 90, y: 0 }]);
  assert.equal(at('photo').imageAlt, 'Un pixel');
  assert.deepEqual(result.missingImages, ['perdue']);
  assert.match(at('avis').text, /^Ada Exemple : À revoir\n↳ Visiteur : Fait\nÀ propos de : Oui & non$/u);
  assert.equal(result.scene.objects.find(({ id }) => id === 'mural-vote-0').text, 'Vote « Choix »\n3 · Oui & non');

  // Rien de caché ni aucune adresse signée ne passe, ni dans le tableau, ni dans le compte rendu.
  const written = JSON.stringify(result);
  assert.doesNotMatch(written, /sig=abc|images\.example/u);
  assert.doesNotMatch(JSON.stringify(result.scene), /Confidentiel/u);
  assert.deepEqual(result.report.counts, { imported: 5, simplified: 8, lost: 3 });
  const report = muralReportText(result);
  assert.match(report, /Forme « Nuage » \(x 1200, y 0\) : Forme « cloud » remplacée/u);
  assert.match(report, /Type d’élément inconnu : « table »/u);

  const owner = await account(app.url, 'Ancienne personne de Mural');
  const imported = await fetch(`${app.url}/api/boards/import`, { method: 'POST',
    headers: { Cookie: owner.cookie, 'Content-Type': 'application/json', 'X-Canevif-Account': owner.id, 'X-Canevif-Native-Archive-Shape-Labels': '1' },
    body: JSON.stringify({ format: 'canevif-board', version: 2, name: result.name, scene: result.scene }) });
  const { board, error } = await imported.json();
  assert.equal(imported.status, 201, JSON.stringify(error));
  const opened = await request(app.url, `/api/boards/${board.id}`, { cookie: owner.cookie });
  assert.equal(opened.status, 200);
});

test('le texte mis en forme ne garde que du texte, des styles et des listes', () => {
  assert.deepEqual(readMuralHtml('<ul><li>Un</li><li>Deux<ol><li>Bis</li></ol></li></ul><p>Fin</p>'), {
    text: 'Un\nDeux\nBis\nFin', runs: [],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 3, kind: 'bullet', depth: 1 }, { start: 8, kind: 'ordered', depth: 2 }],
  });
  const hostile = readMuralHtml('<img src=x onerror=alert(1)><script>vol()</script><span style="color:#FF0000FF">rouge</span> 1 < 2 &#0;&lt;b&gt;');
  assert.deepEqual(hostile, { text: 'rouge 1 < 2 <b>', runs: [{ start: 0, end: 5, color: '#ff0000' }], list: [] });
});

test('ce que Mural cache ne ressort nulle part', () => {
  for (const flag of ['invisible', 'hidden']) {
    const result = convertMural({
      votes: [{ title: 'Choix', results: [{ widgetId: 'secret', totalVotes: 3 }] }],
      widgets: [widget('area', 'zone', { [flag]: true, title: 'Secret A' }), widget('area', 'dedans', { parentId: 'zone', title: 'Secret B' }),
        widget('sticky note', 'secret', { parentId: 'dedans', text: 'Secret C' }), widget('comment', 'c', { message: 'Secret D', referenceWidgetId: 'secret' }),
        widget('comment', 'd', { message: 'Public', hideOwner: true })],
    });
    assert.doesNotMatch(JSON.stringify(result) + muralReportText(result), /Secret/u);
    assert.equal(result.report.counts.lost, 4);
    assert.equal(result.scene.objects.find(({ id }) => id === 'm-d').text, 'Une personne : Public');
  }
});

test('ce qui dépend d’un élément caché ou absent est écarté, où qu’il soit dans la liste', () => {
  const filler = Array.from({ length: muralConversionLimits.widgets }, () => null);
  const cases = {
    'zone cachée au-delà de la limite': [widget('sticky note', 'n', { parentId: 'z', text: 'Secret' }), ...filler, widget('area', 'z', { hidden: true })],
    'contenant caché d’un autre type': [widget('table', 'g', { hidden: true }), widget('sticky note', 'n', { parentId: 'g', text: 'Secret' })],
    'contenant absent': [widget('sticky note', 'n', { parentId: 'absent', text: 'Secret' })],
    'commentaire d’un élément absent': [widget('comment', 'c', { referenceWidgetId: 'absent', message: 'Secret' })],
    'commentaire d’un commentaire': [widget('comment', 'a', { referenceWidgetId: 'b', message: 'Secret' }), widget('comment', 'b', { referenceWidgetId: 's', message: 'Secret' }), widget('text', 's', { invisible: true })],
    'zones en cycle': [widget('area', 'a', { parentId: 'b', title: 'Secret' }), widget('area', 'b', { parentId: 'a', hidden: true, title: 'Secret' })],
    'libellé vers un élément absent': [widget('arrow', 'l', { ...arrow, startRefId: 'absent', label: { labels: [{ text: 'Secret' }] } })],
    'libellé vers un identifiant numérique caché': [widget('sticky note', 7, { hidden: true }), widget('arrow', 'l', { ...arrow, endRefId: 7, label: { labels: [{ text: 'Secret' }] } })],
    'libellé vers un élément caché au-delà de la limite': [widget('arrow', 'l', { ...arrow, endRefId: 's', label: { labels: [{ text: 'Secret' }] } }), ...filler, widget('text', 's', { hidden: true })],
    'libellé de liaison': [widget('sticky note', 's', { hidden: true }), widget('arrow', 'l', { ...arrow, startRefId: 's', label: { labels: [{ text: 'Secret' }] } })],
  };
  for (const [name, widgets] of Object.entries(cases)) {
    const result = convertMural({ widgets });
    assert.doesNotMatch(JSON.stringify(result) + muralReportText(result), /Secret/u, name);
  }
});

test('un texte alternatif invisible est omis plutôt que refusé', () => {
  for (const description of ['\u3164', '\u115f', '\u200b\u00ad']) {
    const { scene } = convertMural({ widgets: [widget('image', 'a', { description })] }, { images: new Map([['a', { url: pixel }]]) });
    assert.equal(normalizeImportedObjects(scene.objects)[0].imageAlt, undefined);
  }
});

test('une valeur extrême ne fait pas refuser tout le tableau', () => {
  const result = convertMural({
    mural: { title: `\u202e${'😀'.repeat(100)}` },
    widgets: [
      widget('arrow', 'grande', { ...arrow, points: [{ x: -1e6, y: 0 }, { x: 1e6, y: 0 }] }),
      widget('text', 'haut', { height: undefined, text: 'a\n'.repeat(1000), style: { fontSize: 2000 } }),
      widget('image', 'a', { showCaption: true, caption: 'Légende', description: '😀'.repeat(200) + 'x' }), widget('sticky note', 'a:legende', { text: 'x' }),
      widget('sticky note', 'emoji', { text: 'x' + '😀'.repeat(5000) }), widget('sticky note', 'emoji', { text: 'double' }),
    ],
  }, { images: new Map([['a', { url: pixel }]]) });
  assert.equal(nameText(result.name, 'Le nom', 120), result.name);
  assert.equal(normalizeImportedObjects(result.scene.objects).length, 6);
  assert.ok(result.scene.objects.every(({ text = '' }) => text.isWellFormed()));
});

test('un fichier malformé ou démesuré ne casse pas la conversion', () => {
  for (const source of [undefined, null, [], 'x', { widgets: 'x' }, { widgets: [null, 3, {}, { type: 'arrow', id: 'a', x: 0, y: 0, width: 1, height: 1 }] }]) {
    assert.equal(convertMural(source).scene.objects.length, 0);
    assert.equal(convertMural(source).importable, false);
  }
  const cycle = convertMural({ widgets: [widget('area', 'a', { parentId: 'b' }), widget('area', 'b', { parentId: 'a' }), widget('area', '__proto__', { parentId: '__proto__' })] });
  assert.ok(cycle.scene.objects.every(({ frameParentId }) => frameParentId === undefined));

  const many = convertMural({ widgets: [widget('area', 'zone', { style: areaStyle }), ...Array.from({ length: 700 }, (_, index) => widget('sticky note', `n${index}`, { parentId: 'zone', text: 'x' }))] });
  assert.equal(many.scene.objects.filter(({ frameParentId }) => frameParentId).length, 599);
  assert.equal(many.report.counts.simplified, 101);

  const long = convertMural({ widgets: [widget('sticky note', 'long', { htmlText: `<b>${'é'.repeat(9000)}</b>` })] });
  assert.equal(long.scene.objects[0].text.length, muralConversionLimits.text);
  assert.equal(long.scene.textFormats.length, 0);
  const link = convertMural({ widgets: [widget('sticky note', 'l', { hyperlink: 'javascript:alert(1)' })] });
  assert.equal(link.scene.objects[0].linkUrl, undefined);

  const started = performance.now();
  readMuralHtml('<a '.repeat(60_000));
  readMuralHtml('<b>'.repeat(60_000) + 'x');
  readMuralHtml('<ul><li>'.repeat(20_000));
  for (let index = 0; index < 20; index += 1) readMuralHtml('<p>x'.repeat(50_000));
  assert.ok(performance.now() - started < 2000);
});
