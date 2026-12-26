import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { packPreview, unpackPreview } from '../../server/board-preview-format.mjs';
import { boardPreviewObjects, createBoardPreviews } from '../../server/board-preview.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

// Les imports sans extension de Vite se résolvent ici vers les sources, comme pour le rendu SVG.
const hook = registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(
    specifier.startsWith('./') && !/\.\w+$/u.test(specifier) && context.parentURL?.includes('/src/') ? `${specifier}.ts` : specifier, context),
});
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { codeBlockColors } = await import('../../src/code-block.ts');
const { videoTileColors } = await import('../../src/board-video-tile.ts');
const { documentPreviewStyle } = await import('../../src/board-document-preview.ts');
const { chartStyle } = await import('../../src/board-chart-geometry.ts');
hook.deregister();

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=';
const object = (type, id, settings = {}) => ({ type, id, x: 0, y: 0, w: 60, h: 40, ...settings });
/** Un repère à chaque coin fixe la taille du contenu, donc l’échelle de la tuile. */
const corners = (w, h) => [object('rect', 'corner-a', { w: 1, h: 1 }), object('rect', 'corner-z', { x: w - 1, y: h - 1, w: 1, h: 1 })];
const drawing = objects => renderBoardSvg(objects).text();

const everyType = [
  object('frame', 'zone', { x: -10, y: -10, w: 420, h: 260, text: 'Idées', fontSize: 24, stroke: '#2f66e8', strokeWidth: 3, linePattern: 'dashed' }),
  object('frame', 'inner', { x: 210, y: 130, w: 180, h: 110, frameParentId: 'zone', gridArea: { version: 1 }, strokeWidth: 2, frameTitleHidden: true, text: 'Titre masqué' }),
  object('sticky', 'note', { w: 90, h: 90, text: 'Écrire la suite', tags: ['Urgent', 'Mardi'], color: '#c5e8ff', layer: 4 }),
  object('sticky', 'round', { x: 100, w: 70, h: 70, shape: 'ellipse', text: 'Rond', fill: '#cdeec2' }),
  object('sticky', 'sketched', { x: 180, w: 60, h: 60, stickySketch: [[[100, 100], [900, 900]]] }),
  object('text', 'title', { x: 250, w: 120, h: 34, text: 'Plan', textColor: '#d9413b', fontWeight: 'bold', textAlign: 'center' }),
  object('rect', 'turned', { x: 260, y: 50, text: 'Tourné', rotation: 20, rotationActive: true, opacity: 0.5 }),
  object('rect', 'diamond', { x: 330, y: 50, shape: 'diamond', fill: '#ffd0d8', stroke: '#33404b', strokeWidth: 2 }),
  object('ellipse', 'oval', { x: 0, y: 110, text: 'Ovale' }),
  object('rect', 'root', { x: 70, y: 110, mindMapParentId: null, text: 'Racine' }),
  object('rect', 'leaf', { x: 150, y: 110, mindMapParentId: 'root', mindMapBranchStyle: { stroke: '#123456', strokeWidth: 3, linePattern: 'dotted', lineStartArrow: 'none', lineEndArrow: 'arrow' } }),
  object('connector', 'link-b', { fromId: 'note', toId: 'round', lineAnchors: 'outline', lineRoute: 'curve', text: 'vers', strokeWidth: 2 }),
  object('connector', 'link-a', { fromId: 'round', toId: 'note', lineAnchors: 'outline', lineRoute: 'curve', strokeWidth: 2 }),
  object('arrow', 'arrow', { x: 10, y: 170, points: [{ x: 0, y: 0 }, { x: 60, y: 20 }] }),
  object('connector', 'loop', { fromId: 'oval', toId: 'oval', text: 'relire', strokeWidth: 2 }),
  object('connector', 'outlined-loop', { fromId: 'turned', toId: 'turned', lineAnchors: 'outline', strokeWidth: 2 }),
  object('connector', 'orphan', { x: 20, y: 210, w: 40, h: 20, fromId: 'gone', toId: 'note', strokeWidth: 2 }),
  object('pen', 'dot', { x: 75, y: 200, w: 0, h: 0, points: [{ x: 0, y: 0 }], stroke: '#7b52d3', strokeWidth: 4 }),
  object('pen', 'trace', { x: 80, y: 170, points: [{ x: 0, y: 0 }, { x: 20, y: 30 }, { x: 60, y: 5 }], stroke: '#7b52d3', strokeWidth: 4 }),
  object('image', 'picture', { x: 150, y: 170, url: png, text: 'Légende' }),
  object('card', 'card', { x: 220, y: 140, w: 80, h: 50, text: 'Carte' }),
  object('card', 'mirror', { x: 305, y: 140, w: 80, h: 50, cardMirrorOf: 'card' }),
  object('table', 'table', { x: 0, y: 260, w: 180, h: 90, text: serializeTableText([['A', 'B'], ['1', '']]), points: [{ x: 255, y: 0xffeecc }] }),
  object('code', 'code', { x: 190, y: 260, w: 180, h: 90, text: 'const a = 1;\nconst b = 2;' }),
  object('document', 'document', { x: 0, y: 360, w: 180, h: 120, text: encodeBoardDocument({ title: 'Compte rendu', blocks: [{ id: 'a', kind: 'paragraph', text: 'Décidé.' }] }) }),
  object('chart', 'chart', { x: 190, y: 360, w: 200, h: 140, text: encodeBoardChart({ kind: 'bar', title: 'Votes', series: 'Voix', unit: '', rows: [{ label: 'Oui', value: 4 }, { label: 'Non', value: 2 }] }) }),
  object('video', 'video', { x: 0, y: 490, w: 160, h: 90, text: 'Entretien' }),
];

test('a readable board keeps exactly the same drawing', async () => {
  const { styles, objects } = JSON.parse(JSON.stringify(packPreview(boardPreviewObjects(everyType))));
  assert.equal(await drawing(unpackPreview({ styles, objects })), await drawing(everyType));
  assert.deepEqual(boardPreviewObjects([]), []);
});

test('only drawing fields leave the server', () => {
  const secret = 'ne doit pas partir';
  const extras = { cardAssigneeId: secret, linkUrl: `https://example.test/${secret}`, attachmentId: secret, imageAlt: secret, groupId: secret,
    locked: true, prototypeTargetId: secret, cardDescription: secret, cardDueDate: secret, author: secret, userId: secret };
  const preview = boardPreviewObjects(everyType.map(item => ({ ...extras, ...item })));
  assert.doesNotMatch(JSON.stringify(preview), /ne doit pas partir|locked|Alt|Assignee|author/u);
  assert.equal(JSON.stringify(preview).includes('Titre masqué'), false);
  const known = new Set(preview.map(({ id }) => id));
  assert.equal(known.size, everyType.length);
  assert.equal(everyType.some(({ id }) => known.has(id)), false);
  for (const { fromId, toId, mindMapParentId, frameParentId } of preview) {
    for (const id of [fromId, toId, mindMapParentId, frameParentId]) assert.ok(id == null || known.has(id));
  }
});

test('small objects become plain blocks, invisible ones leave, and what holds the drawing stays', () => {
  const scene = [
    ...corners(10_000, 6_000),
    object('sticky', 'small', { x: 500, y: 500, w: 200, h: 200, text: 'Illisible ici '.repeat(20), color: '#c5e8ff' }),
    object('sticky', 'round', { x: 900, y: 500, w: 200, h: 200, shape: 'ellipse', text: 'Illisible aussi '.repeat(20) }),
    object('text', 'line', { x: 500, y: 900, w: 700, h: 30, text: 'Une ligne trop petite', textColor: '#d9413b' }),
    object('text', 'title', { x: 500, y: 1200, w: 4000, h: 400, text: 'Grand titre', fontSize: 300 }),
    object('code', 'code', { x: 500, y: 2000, w: 900, h: 600, text: 'secret()' }),
    object('document', 'document', { x: 1500, y: 2000, w: 900, h: 600, text: encodeBoardDocument({ title: 'Titre', blocks: [] }) }),
    object('video', 'video', { x: 2500, y: 2000, w: 100, h: 60 }),
    object('chart', 'chart', { x: 2700, y: 2000, w: 90, h: 60, text: 'x' }),
    object('rect', 'speck', { x: 5000, y: 5000, w: 4, h: 4 }),
    object('rect', 'tied', { x: 5100, y: 5000, w: 4, h: 4 }),
    object('connector', 'link', { fromId: 'small', toId: 'tied', strokeWidth: 1 }),
    object('connector', 'erased', { fromId: 'small', toId: 'round', strokeWidth: 0 }),
    object('frame', 'zone', { x: 400, y: 400, w: 3000, h: 2600 }),
    object('table', 'table', { x: 4000, y: 2000, w: 1500, h: 900, text: serializeTableText([['Confidentiel', 'B'], ['1', '2']]) }),
  ];
  const preview = boardPreviewObjects(scene);
  const at = (x, y) => preview.find(item => item.x === x && item.y === y);
  const { fontSize, lines, ...note } = at(500, 500);
  assert.deepEqual(note, { id: note.id, type: 'rect', x: 500, y: 500, w: 200, h: 200, shape: 'rectangle', fill: '#c5e8ff', strokeWidth: 0 });
  assert.ok(fontSize > 0 && lines > 0 && lines <= 4, 'un texte illisible ne laisse que sa taille et ses lignes');
  assert.equal(at(900, 500).shape, 'ellipse');
  assert.deepEqual([at(500, 900).type, at(500, 900).textColor, at(500, 900).text], ['text', '#d9413b', undefined]);
  assert.equal(at(500, 1200).text, 'Grand titre');
  assert.equal(at(500, 2000).fill, codeBlockColors.surface);
  assert.deepEqual([at(1500, 2000).fill, at(1500, 2000).stroke], [documentPreviewStyle.paper, documentPreviewStyle.border]);
  assert.equal(at(2500, 2000).fill, videoTileColors.surface);
  assert.deepEqual([at(2700, 2000).fill, at(2700, 2000).stroke], [chartStyle.paper, chartStyle.border]);
  assert.equal(at(5000, 5000), undefined);
  assert.ok(at(5100, 5000));
  const [link, erased] = preview.filter(({ type }) => type === 'connector');
  assert.equal(link.strokeWidth, 2, 'un lien fin s’épaissit deux fois au plus');
  assert.equal(erased.strokeWidth, 0);
  assert.ok(at(400, 400).strokeWidth * 452 / 10_064 > 0.59, 'le contour d’une zone reste visible');
  assert.equal(at(4000, 2000).text, serializeTableText([['', ''], ['', '']]));
  assert.doesNotMatch(JSON.stringify(preview), /Illisible|secret|Confidentiel|trop petite/u);
});

test('a zone title saved on several lines keeps one line in the preview', () => {
  const [preview] = boardPreviewObjects([object('frame', 'zone', { x: 0, y: 0, w: 400, h: 200, fontSize: 24, text: '\nPhase 1\nDécouvrir' })]);
  assert.equal(preview.text, 'Phase 1 Découvrir');
});

test('a loop and a pen dot shrink like the rest of the board', () => {
  const scene = size => boardPreviewObjects([...corners(size, size / 2), object('rect', 'step', { x: 500, y: 500, w: 200, h: 100 }),
    object('connector', 'loop', { fromId: 'step', toId: 'step' }), object('pen', 'dot', { x: 900, y: 500, w: 0, h: 0, points: [{ x: 0, y: 0 }], strokeWidth: 4 })]);
  assert.deepEqual(scene(3_000).map(({ type }) => type), ['rect', 'rect', 'rect', 'connector', 'pen']);
  assert.equal(scene(60_000).some(({ type }) => type === 'pen'), false, 'un point invisible dans la tuile ne part pas');
});

test('a tagged note without width leaves the other texts readable', () => {
  const scene = [...corners(10_000, 6_000), object('sticky', 'flat', { x: 100, y: 100, w: 0, h: 4_000, tags: ['Urgent'] }),
    object('text', 'line', { x: 500, y: 900, w: 700, h: 30, text: 'Une ligne trop petite', fontSize: 11 })];
  const preview = boardPreviewObjects(scene);
  assert.ok(preview.find(({ type }) => type === 'text').lines > 0);
  assert.doesNotMatch(JSON.stringify(preview), /null/u, 'aucune taille impossible à calculer');
});

test('the largest images leave first, within one bounded answer', () => {
  const heavy = (id, size, x) => object('image', id, { x, w: size, h: size, url: png.padEnd(700_000, 'A') });
  const images = [100, 90, 80, 70, 60, 50].map((size, position) => heavy(`image-${size}`, size, position * 120));
  const preview = boardPreviewObjects([...images, object('image', 'light', { x: 800, w: 40, h: 40, url: png }), object('image', 'remote', { x: 900, w: 200, h: 200, url: 'https://example.test/a.png' })]);
  assert.deepEqual(preview.map(({ type, w }) => [type, w]), [['image', 100], ['image', 90], ['image', 80], ['image', 70], ['rect', 60], ['rect', 50], ['image', 40], ['rect', 200]]);
  assert.ok(JSON.stringify(preview).length < 3_100_000);
  assert.doesNotMatch(JSON.stringify(preview), /https/u);
});

test('a loaded board stays light: bounded texts, points and objects', () => {
  const text = 'Une idée à discuter pendant l’atelier';
  const notes = Array.from({ length: 28 * 19 }, (_, i) => object('sticky', `note-${i}`, { x: (i % 28) * 160, y: Math.floor(i / 28) * 160, w: 160, h: 160, fontSize: i < 10 ? 90 : 60, text: `${text} ${i}` }));
  const preview = boardPreviewObjects(notes);
  const written = preview.filter(item => item.text);
  assert.equal(written.length, 500);
  assert.equal(written.filter(item => item.fontSize === 90).length, 10);
  assert.equal(preview.filter(item => item.lines).length, 32, 'les autres se devinent');
  const tiny = boardPreviewObjects(notes.map(note => ({ ...note, fontSize: note.fontSize / 3 })));
  assert.equal(tiny.filter(item => item.text).length, 10, 'trop nombreux, les petits textes se devinent tous');
  const crowd = Array.from({ length: 5000 }, (_, i) => object('sticky', `n-${i}`, { x: (i % 100) * 170, y: Math.floor(i / 100) * 170, w: 160, h: 160, text }));
  const packed = packPreview(boardPreviewObjects(crowd));
  const latest = boardPreviewObjects(Array.from({ length: 13_000 }, (_, i) => object('sticky', `m-${i}`, { x: (i % 130) * 170, y: Math.floor(i / 130) * 170, w: 160, h: 160 })));
  assert.equal(latest.length, 12_000);
  assert.ok(Math.abs(latest.filter(({ y }) => y >= 75 * 170).length - 3_000) < 100, 'à taille égale, les notes les plus récentes restent autant que les autres');
  assert.ok(unpackPreview(packed).reduce((sum, item) => sum + Math.ceil(item.lines ?? 0), 0) <= 4000);
  assert.ok(packed.styles.length < 5 && JSON.stringify(packed).length < 200_000, 'un aspect répété ne s’écrit qu’une fois');

  const strokes = Array.from({ length: 200 }, (_, i) => object('pen', `pen-${i}`, { y: i, w: 1000, h: 2,
    points: Array.from({ length: 1000 }, (_, step) => ({ x: step, y: step % 2 })) }));
  const paths = boardPreviewObjects(strokes);
  assert.ok(paths.reduce((sum, item) => sum + item.points.length, 0) <= 40_000);
  for (const { points } of paths) assert.deepEqual([points[0].x, points.at(-1).x], [0, 999]);

  // Des points très éloignés dans des boîtes minuscules, des lignes, des tables et des croquis à la limite de ce qui s’enregistre.
  const far = Array.from({ length: 8192 }, (_, i) => ({ x: (i * 7919 % 9973) * 100, y: (i * 104729 % 9967) * 100 }));
  const sketch = Array.from({ length: 4 }, (_, stroke) => Array.from({ length: 64 }, (_, i) => [i * 15, stroke * 200]));
  const heavy = boardPreviewObjects(Array.from({ length: 200 }, (_, i) => [
    object('pen', `far-${i}`, { x: i * 50, points: far }), object('line', `line-${i}`, { x: i * 50, y: 100, points: [{ x: 0, y: 0 }, { x: 40, y: 40 }, ...far] }),
    object('table', `table-${i}`, { x: i * 50, y: 200, w: 400, h: 400, points: far, text: serializeTableText(Array(24).fill(Array(10).fill(''))) }),
    object('sticky', `sketch-${i}`, { x: i * 50, y: 700, w: 400, h: 400, stickySketch: sketch }),
  ]).flat());
  const total = type => heavy.filter(item => item.type === type).reduce((sum, item) => sum + (item.points?.length ?? 0) + (item.stickySketch?.flat().length ?? 0), 0);
  assert.ok(total('pen') <= 40_000 && total('table') + total('sticky') <= 40_000);
  assert.ok(heavy.filter(({ type }) => type === 'line').every(({ points }) => points.length === 2), 'une ligne ne se dessine que d’un point à l’autre');
  assert.ok(total('sticky') > 0, 'une table trop lourde ne prive pas les croquis de leur place');
  assert.ok(JSON.stringify(packPreview(heavy)).length < 3_000_000);

  const many = Array.from({ length: 13_000 }, (_, i) => object('rect', `r-${i}`, { x: (i % 130) * 10, y: Math.floor(i / 130) * 10, w: i % 13 ? 9 : 3, h: 5 }));
  const linked = [...many, object('connector', 'far', { fromId: 'r-0', toId: 'r-13' })];
  const kept = boardPreviewObjects(linked);
  assert.ok(kept.length <= 12_000);
  assert.ok(kept.every(({ type, fromId, toId }) => type !== 'connector' || fromId && toId));
});

test('a preview carries the colours of the tags it shows, and no other', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE board_objects (board_id TEXT, id TEXT, payload TEXT, created_revision INTEGER, deleted INTEGER DEFAULT 0)');
  const write = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)');
  const previews = createBoardPreviews(db, { readTags: () => [{ label: 'Urgent', color: '#d9413b' }, { label: 'Client' }, { label: 'Confidentiel', color: '#1f9d55' }] });
  write.run('a', 'one', JSON.stringify(object('sticky', 'one', { text: 'Suite', tags: ['urgent', 'Client'] })));
  const near = JSON.parse(previews.read('a', 1));
  assert.deepEqual(near.tagColors, [{ label: 'Urgent', color: '#d9413b' }]);
  assert.deepEqual(unpackPreview(near)[0].tags, ['urgent', 'Client']);
  for (const corner of corners(60_000, 40_000)) write.run('a', corner.id, JSON.stringify(corner));
  const far = JSON.parse(previews.read('a', 2));
  assert.equal(far.tagColors, undefined, 'too small to show its tags');
  db.close();
});

test('answers are kept per revision, within a bounded memory', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE board_objects (board_id TEXT, id TEXT, payload TEXT, created_revision INTEGER, deleted INTEGER DEFAULT 0)');
  const write = db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)');
  const previews = createBoardPreviews(db);
  const note = (id, text) => JSON.stringify(object('sticky', id, { text }));
  write.run('a', 'one', note('one', 'Avant'));
  const first = previews.read('a', 1);
  write.run('a', 'two', note('two', 'Après'));
  assert.equal(previews.read('a', 1), first);
  const second = previews.read('a', 2);
  assert.equal(JSON.parse(second).revision, 2);
  assert.deepEqual(unpackPreview(JSON.parse(second)).map(({ text }) => text), ['Avant', 'Après']);
  previews.forget('a');
  assert.notEqual(previews.read('a', 2), second);
  for (let i = 0; i < 12; i++) {
    for (let k = 0; k < 4; k++) write.run(`heavy-${i}`, `image-${k}`, JSON.stringify(object('image', `image-${k}`, { x: k * 70, url: png.padEnd(700_000, 'A') })));
    previews.read(`heavy-${i}`, 1);
  }
  const last = previews.read('heavy-11', 1);
  assert.equal(previews.read('heavy-11', 1), last);
  assert.notEqual(previews.read('a', 2), second, 'la plus ancienne réponse a laissé sa place');
  db.close();
});

test('one account cannot keep the server busy with previews', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE board_objects (board_id TEXT, id TEXT, payload TEXT, created_revision INTEGER, deleted INTEGER DEFAULT 0)');
  let time = 0;
  const previews = createBoardPreviews(db, { clock: () => time += 2_500 });
  const busy = { code: 'rate_limited', status: 429 };
  for (let revision = 1; revision <= 4; revision++) previews.read('a', revision, 'nour');
  assert.throws(() => previews.read('a', 5, 'nour'), busy, 'dix secondes de préparation en une minute, pas davantage');
  const ready = previews.read('a', 5, 'camille');
  assert.equal(previews.read('a', 5, 'nour'), ready, 'une réponse déjà prête reste servie');
  time += 60_000;
  assert.ok(previews.read('a', 6, 'nour'));
  db.close();
});

test('the preview follows the rights of the board and never shows private work', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all(['Iris', 'Alix', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (actor, path, { method = 'GET', body, pin = actor?.id } = {}) =>
    request(app.url, path, { cookie: actor?.cookie, method, body, headers: pin && { 'X-Canevif-Account': pin } });
  const shared = object('sticky', randomUUID(), { w: 160, h: 160, text: 'Idée commune' });
  const { board } = (await call(owner, '/api/boards/import', { method: 'POST', body: { name: 'Titre privé', objects: [shared],
    comments: [{ id: randomUUID(), objectId: shared.id, parentId: null, text: 'Commentaire interne', resolved: false }] } })).data;
  const path = `/api/boards/${board.id}`;
  for (const [person, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, { method: 'POST', body: { email: person.email, role } })).status, 200);
  }
  const round = (await call(owner, `${path}/private-workshop`, { method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } })).data.round;
  const saved = await call(editor, `${path}/private-workshop`, { method: 'POST', body: { action: 'save-note', roundId: round.id, noteId: 'mine', text: 'Pensée encore secrète', x: 0, y: 200 } });
  assert.equal(saved.status, 200);

  for (const person of [owner, editor, reader]) {
    const { status, data } = await call(person, `${path}/preview`);
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(data).sort(), ['objects', 'revision', 'styles']);
    assert.deepEqual(unpackPreview(data).map(({ type, text }) => [type, text]), [['sticky', 'Idée commune']]);
    assert.doesNotMatch(JSON.stringify(data), /secrète|interne|privé|Alix|Iris|example\.test/u);
    assert.equal(JSON.stringify(data).includes(shared.id), false);
  }
  const refused = async (actor, suffix, options, status, code) => {
    const result = await call(actor, `${path}/preview${suffix}`, options);
    assert.deepEqual([result.status, result.data.code], [status, code]);
  };
  await refused(outsider, '', {}, 404, 'board_not_found');
  await refused(null, '', {}, 401, 'unauthorized');
  await refused(owner, '', { pin: editor.id }, 403, 'board_account_changed');
  await refused(owner, '', { pin: null }, 403, 'board_account_changed');
  await refused(owner, '', { method: 'POST', body: {} }, 404, 'not_found');
  await refused(owner, '?all=1', {}, 404, 'not_found');
  await refused(owner, '/image', {}, 404, 'not_found');

  assert.equal((await call(owner, `${path}/private-workshop`, { method: 'POST', body: { action: 'close', roundId: round.id } })).status, 200);
  const revealed = (await call(reader, `${path}/preview`)).data;
  assert.ok(unpackPreview(revealed).some(({ text }) => text === 'Pensée encore secrète'), 'une note révélée est du contenu commun');
  assert.doesNotMatch(JSON.stringify(revealed), new RegExp(`Alix|${editor.id}`, 'u'));

  // La réponse reste prête pour les autres : c’est le droit, relu à chaque fois, qui ferme la porte.
  assert.equal((await call(owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, { method: 'DELETE' })).status, 200);
  await refused(reader, '', {}, 404, 'board_not_found');
  assert.equal((await call(editor, `${path}/preview`)).status, 200);

  assert.equal((await call(owner, path, { method: 'DELETE' })).status, 200);
  await refused(owner, '', {}, 404, 'board_not_found');
});
