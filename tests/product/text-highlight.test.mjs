import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { accepted, sticky, visitorServer } from '../support/visitor-guests.mjs';

const [yellow, green, blue] = ['#ffe45c', '#a8ec9c', '#9fd8ff'];
const format = (basis, runs, more) => ({ version: 1, label: { basis, ...(runs && { runs }), ...more } });
const marked = (basis, ...marks) => format(basis, marks.map(([start, end, highlight, more]) => ({ start, end, ...more, highlight })));
const olderFeatures = '&richText=1&richTextLists=1&richTextLinks=1&richTextShapeLabels=1&richCopy=1';
const features = `${olderFeatures}&richTextHighlights=1`;
const plain = (type, text, more) => ({ ...sticky(0, 0), type, text, ...more });

async function fixture(t, objects) {
  const server = await visitorServer(t);
  const owner = await server.account('Camille');
  const boardId = await server.board(owner, 'Surlignage', objects);
  const path = `/api/boards/${boardId}`;
  const join = (user = owner, query = features) => server.member(user, boardId, query);
  const call = (route, method = 'GET', body, headers) => server.call(route, { ...owner, method, body, headers });
  const read = (id = boardId, highlights = true) => accepted(server.call(`/api/boards/${id}/native-archive`, { ...owner, headers: {
    'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1',
    ...(highlights && { 'X-Canevif-Text-Highlights': '1' }) } }));
  const formatOf = async (objectId, id, highlights) => (await read(id, highlights)).textFormats.find(entry => entry.objectId === objectId)?.format ?? null;
  const sql = work => { const db = server.database(); try { return work(db); } finally { db.close(); } };
  /** Une écriture de texte enrichi, avec ce que son auteur voyait. */
  async function write(live, object, seen, next, { text = object.text, from = object.text, refused = false } = {}) {
    const { revision } = await server.scene(owner, boardId);
    const op = { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: revision, expectedText: from, expectedTextFormat: seen,
      patch: text === from ? {} : { text }, textFormat: next };
    live.send({ type: 'op-rich-text', draftScope: live.draftScope, op });
    const answer = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
    assert.equal(answer.type, refused ? 'error' : 'op', JSON.stringify(answer));
    return answer;
  }
  return { server, owner, boardId, path, join, call, read, formatOf, sql, write };
}

test('un surlignage se garde à côté du format, sans aucun texte, et une page d’avant n’en voit rien', async t => {
  const note = sticky(0, 0, { text: 'Bonjour tout le monde' });
  const shape = plain('rect', 'Forme', { x: 300 });
  const f = await fixture(t, [note, shape]);
  const [page, older] = [await f.join(), await f.join(undefined, olderFeatures)];
  const snapshot = await page.next(({ type }) => type === 'snapshot');
  assert.equal(snapshot.richText.highlights, true);
  assert.equal((await older.next(({ type }) => type === 'snapshot')).richText.highlights, undefined);

  const full = format(note.text, [{ start: 0, end: 4, bold: true, highlight: yellow }, { start: 4, end: 7, highlight: yellow }, { start: 8, end: 12, highlight: green }]);
  const { op, textFormat } = await f.write(page, note, null, full);
  assert.deepEqual(textFormat, full);
  const seen = await older.next(frame => frame.op?.id === op.id);
  assert.deepEqual(seen.textFormat, format(note.text, [{ start: 0, end: 4, bold: true }]));
  await f.write(page, shape, null, marked(shape.text, [0, 5, blue]));

  // La ligne masquée ne donne que des places, des couleurs et une empreinte.
  const rows = f.sql(db => db.prepare("SELECT id, payload, deleted FROM board_objects WHERE id LIKE ':highlight%' ORDER BY id").all());
  assert.equal(rows.length, 2);
  for (const { payload, deleted } of rows) {
    assert.equal(deleted, 1);
    assert.deepEqual(Object.keys(JSON.parse(payload)).sort(), ['basis', 'generation', 'marks']);
    assert.doesNotMatch(payload, /Bonjour|Forme/u);
  }
  // Ce que la version précédente lit reste un format qu’elle connaît.
  assert.ok(f.sql(db => db.prepare('SELECT format FROM board_rich_text').all()).every(({ format: saved }) => !saved.includes('highlight')));
  const scene = JSON.stringify(await f.server.scene(f.owner, f.boardId));
  assert.doesNotMatch(scene, /highlight/u);
  assert.equal(await f.formatOf(shape.id, f.boardId, false), null);
  assert.deepEqual(await f.formatOf(shape.id), marked(shape.text, [0, 5, blue]));

  for (const id of [':highlight:x', `:highlight:${note.id}`]) {
    const opId = randomUUID();
    page.send({ type: 'op', draftScope: page.draftScope, op: { id: opId, kind: 'create', object: { ...note, id } } });
    assert.equal((await page.next(frame => frame.opId === opId)).type, 'error');
  }
  await f.write(page, note, full, null);
  assert.equal(f.sql(db => db.prepare('SELECT count(*) AS n FROM board_objects WHERE id = ?').get(`:highlight:${note.id}`).n), 0);
});

test('une page d’avant garde le surlignage qu’elle ne voit pas, et deux personnes ne s’écrasent pas', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  const [page, older] = [await f.join(), await f.join(undefined, olderFeatures)];
  const first = marked(note.text, [3, 7, yellow]);
  await f.write(page, note, null, first);
  // Gras posé par la page d’avant : le surlignage reste, et la nouvelle page l’apprend.
  const bold = format(note.text, [{ start: 0, end: 2, bold: true }]);
  const { op } = await f.write(older, note, null, bold);
  const both = format(note.text, [{ start: 0, end: 2, bold: true }, { start: 3, end: 7, highlight: yellow }]);
  assert.deepEqual((await page.next(frame => frame.op?.id === op.id)).textFormat, both);
  // Texte réécrit devant : les plages se décalent.
  const text = 'et un deux trois';
  await f.write(older, note, bold, format(text, [{ start: 3, end: 5, bold: true }]), { text });
  const moved = format(text, [{ start: 3, end: 5, bold: true }, { start: 6, end: 10, highlight: yellow }]);
  assert.deepEqual(await f.formatOf(note.id), moved);

  // Deux personnes sur le même texte : la seconde, partie de l’ancien état, est refusée sans rien perdre.
  const other = await f.join();
  const target = { ...note, text };
  await f.write(page, target, moved, format(text, [...moved.label.runs, { start: 11, end: 16, highlight: green }]));
  const late = await f.write(other, target, moved, format(text, [{ start: 0, end: 2, highlight: blue }]), { refused: true });
  assert.equal(late.code, 'rich_text_changed');
  assert.deepEqual(await f.formatOf(note.id), format(text, [...moved.label.runs, { start: 11, end: 16, highlight: green }]));
  // Retirer reste possible à qui le voit.
  await f.write(page, target, await f.formatOf(note.id), null);
  assert.equal(await f.formatOf(note.id), null);
});

test('un serveur d’avant qui réécrit le texte périme le surlignage au lieu de le déplacer au hasard', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  await f.write(await f.join(), note, null, marked(note.text, [3, 7, yellow]));
  f.sql(db => db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.text', 'autre chose') WHERE id = ?").run(note.id));
  assert.equal(await f.formatOf(note.id), null);
  assert.deepEqual((await (await f.join()).next(({ type }) => type === 'snapshot')).textFormats, []);
});

test('version, restauration, duplication, archive et suppression annulée rendent le surlignage', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const bare = sticky(300, 0, { text: 'nu' });
  const f = await fixture(t, [note, bare]);
  const page = await f.join();
  const full = format(note.text, [{ start: 3, end: 7, italic: true, highlight: yellow }]);
  await f.write(page, note, null, full);
  await f.write(page, bare, null, marked(bare.text, [0, 2, green]));
  const { version } = await (async () => (await f.call(`${f.path}/versions`, 'POST', { name: 'Avant' })).data)();
  await f.write(page, note, full, null);

  const versionHeaders = { 'X-Canevif-Version-Text-Formats': '1', 'X-Canevif-Version-Shape-Labels': '1' };
  const preview = async headers => (await accepted(f.call(`${f.path}/versions/${version.id}`, 'GET', undefined, { ...versionHeaders, ...headers }))).textFormats;
  const byId = (a, b) => a.objectId < b.objectId ? -1 : 1;
  assert.deepEqual((await preview({ 'X-Canevif-Text-Highlights': '1' })).sort(byId),
    [{ objectId: note.id, format: full }, { objectId: bare.id, format: marked(bare.text, [0, 2, green]) }].sort(byId));
  assert.deepEqual(await preview(), [{ objectId: note.id, format: format(note.text, [{ start: 3, end: 7, italic: true }]) }]);

  // Copie de la version : les objets y reçoivent d’autres identifiants ou les mêmes, mais leur surlignage les suit.
  const restored = (await f.call(`${f.path}/versions/${version.id}`, 'POST', { name: 'Rendu' })).data.board.id;
  const highlighted = async id => (await f.read(id)).textFormats.map(({ format: { label } }) => [label.basis, label.runs]).sort();
  const expected = [['nu', [{ start: 0, end: 2, highlight: green }]], [note.text, full.label.runs]].sort();
  assert.deepEqual(await highlighted(restored), expected);
  const twin = await f.call(`/api/boards/${restored}/duplicate`, 'POST', { name: 'Double' });
  assert.equal(twin.status, 201, JSON.stringify(twin.data));
  assert.deepEqual(await highlighted(twin.data.board.id), expected);

  const { archiveVersion, ...scene } = await f.read(restored);
  const imported = await f.call('/api/boards/import', 'POST', { format: 'canevif-board', version: archiveVersion, name: 'Archive', scene });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  assert.deepEqual(await highlighted(imported.data.board.id), expected);

  // Supprimer puis rendre.
  const before = await f.read();
  const object = before.objects.find(({ id }) => id === bare.id);
  const removal = randomUUID();
  const answered = id => page.next(frame => frame.op?.id === id || frame.operations?.some(({ op }) => op.id === id) || frame.type === 'batch-error' && frame.id === id);
  page.send({ type: 'op-batch-delete-rich-text', id: removal, draftScope: page.draftScope,
    operations: [{ id: removal, kind: 'delete', objectId: bare.id }],
    expectedScene: { observedRevision: before.revision, objects: [object], textFormats: before.textFormats.filter(({ objectId }) => objectId === bare.id), requireRecovery: true } });
  const removed = await answered(removal);
  assert.notEqual(removed.type, 'batch-error', JSON.stringify(removed));
  assert.equal(await f.formatOf(bare.id), null);
  const { revision } = await f.read();
  const back = randomUUID();
  page.send({ type: 'op-batch-create-rich-text', id: back, draftScope: page.draftScope, operations: [{ id: back, kind: 'create', object }],
    textFormats: [{ objectId: bare.id, format: marked(bare.text, [0, 2, green]) }], expectedDeletions: [{ objectId: bare.id, revision }] });
  const rendered = await answered(back);
  assert.notEqual(rendered.type, 'batch-error', JSON.stringify(rendered));
  assert.deepEqual(await f.formatOf(bare.id), marked(bare.text, [0, 2, green]));

  const kept = () => f.sql(db => db.prepare("SELECT count(*) AS n FROM board_objects WHERE board_id = ? AND id LIKE ':highlights:version:%'").get(f.boardId).n);
  assert.equal(kept(), 1);
  // Une version retirée n’en laisse pas de trace, une fois la suivante enregistrée.
  f.sql(db => db.exec(`PRAGMA foreign_keys = OFF; DELETE FROM board_versions WHERE id = '${version.id}'`));
  await f.write(page, bare, marked(bare.text, [0, 2, green]), null);
  assert.equal((await f.call(`${f.path}/versions`, 'POST', { name: 'Après' })).status, 201);
  assert.equal(kept(), 0);
});

test('un visiteur voit le surlignage à part, ne peut pas le changer et ne le perd pas en écrivant', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  await f.write(await f.join(), note, null, format(note.text, [{ start: 3, end: 7, bold: true, highlight: yellow }]));
  const guest = await f.server.guest(await f.server.link(f.owner, f.boardId));
  const seen = await guest.read();
  assert.deepEqual(seen.textHighlights, [{ objectId: note.id, marks: [{ start: 3, end: 7, highlight: yellow }] }]);
  const base = format(note.text, [{ start: 3, end: 7, bold: true }]);
  assert.deepEqual(seen.textFormats, [{ objectId: note.id, format: base }]);

  const createdRevision = await guest.generation(note.id);
  const text = 'et un deux trois';
  const next = format(text, [{ start: 6, end: 10, bold: true }]);
  const edited = await accepted(guest.edit([{ kind: 'text', objectId: note.id, createdRevision, expected: { text: note.text, format: base }, text, format: next }]));
  assert.deepEqual(await f.formatOf(note.id), format(text, [{ start: 6, end: 10, bold: true, highlight: yellow }]));
  const forged = await guest.edit([{ kind: 'text', objectId: note.id, createdRevision, expected: { text, format: next }, text, format: marked(text, [0, 2, green]) }]);
  assert.equal(forged.status, 400);
  await accepted(guest.history('undo', edited.history.undo));
  assert.deepEqual(await f.formatOf(note.id), format(note.text, [{ start: 3, end: 7, bold: true, highlight: yellow }]));
  assert.doesNotMatch(f.sql(db => JSON.stringify(db.prepare('SELECT * FROM board_operations').all())), /highlight/u);
});

test('la bibliothèque range le surlignage hors de la scène qu’une version précédente relit', async t => {
  const f = await fixture(t, [sticky(0, 0)]);
  const note = sticky(0, 0, { text: 'Modèle' });
  const id = randomUUID();
  const saved = await f.call(`/api/content-library/${id}`, 'PUT', { name: 'Fiche', boardId: f.boardId,
    scene: { objects: [note], textFormats: [{ objectId: note.id, format: marked(note.text, [0, 6, blue]) }] } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const { data } = await f.call(`/api/content-library/${id}`);
  assert.doesNotMatch(JSON.stringify(data.scene), /highlight/u);
  assert.deepEqual(data.textHighlights, [{ objectId: note.id, marks: [{ start: 0, end: 6, highlight: blue }] }]);
});

test('rien du surlignage ne sort pendant un temps privé ni par la liste des objets', async t => {
  const note = sticky(0, 0, { text: 'Secret' });
  const f = await fixture(t, [note]);
  const page = await f.join();
  await f.write(page, note, null, marked(note.text, [0, 6, yellow]));
  const reader = await f.server.account('Noa');
  assert.equal((await f.server.call(f.path, reader)).status, 404);
  const round = await f.call(`${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200, JSON.stringify(round.data));
  for (const route of ['', '/history', '/private-workshop', '/note-last-editors', '/versions']) {
    const { status, data } = await f.call(`${f.path}${route}`);
    assert.doesNotMatch(JSON.stringify(data ?? {}), /:highlight/u, `${route} ${status}`);
  }
  // Une archive ou un schéma relu directement ne contient jamais le texte dans la ligne masquée.
  const text = f.sql(db => db.prepare("SELECT payload FROM board_objects WHERE id LIKE ':%'").all().map(({ payload }) => payload).join('\n'));
  assert.doesNotMatch(text, /Secret/u);
});

test('un passage effacé par un visiteur ou une page d’avant retrouve son surlignage quand on annule', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  const page = await f.join();
  const full = format(note.text, [{ start: 0, end: 2, italic: true }, { start: 3, end: 7, highlight: yellow }]);
  await f.write(page, note, null, full);
  const base = format(note.text, [{ start: 0, end: 2, italic: true }]);
  const text = 'un trois';
  const cut = format(text, [{ start: 0, end: 2, italic: true }]);

  const guest = await f.server.guest(await f.server.link(f.owner, f.boardId));
  const createdRevision = await guest.generation(note.id);
  const erased = await accepted(guest.edit([{ kind: 'text', objectId: note.id, createdRevision, expected: { text: note.text, format: base }, text, format: cut }]));
  assert.deepEqual(await f.formatOf(note.id), cut);
  const undone = await accepted(guest.history('undo', erased.history.undo));
  assert.deepEqual(await f.formatOf(note.id), full);
  await accepted(guest.history('redo', undone.history.redo));
  assert.deepEqual(await f.formatOf(note.id), cut);

  const older = await f.join(undefined, olderFeatures);
  const { textFormat } = await f.write(older, note, cut, base, { from: text, text: note.text });
  assert.deepEqual(textFormat, base);
  assert.deepEqual(await f.formatOf(note.id), full);
  // Retiré exprès par qui le voit, il ne revient pas.
  await f.write(page, note, full, base);
  await f.write(older, note, base, cut, { text });
  await f.write(older, note, cut, base, { from: text, text: note.text });
  assert.deepEqual(await f.formatOf(note.id), base);
});

test('un post-it vidé puis rendu par une page d’avant retrouve son surlignage, et les autres pages l’apprennent', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  const page = await f.join(undefined, `${features}&stickyClearBatches=1`);
  const older = await f.join(undefined, `${olderFeatures}&stickyClearBatches=1`);
  for (const base of [null, format(note.text, [{ start: 0, end: 2, bold: true }])]) {
    const full = format(note.text, [...(base?.label.runs ?? []), { start: 3, end: 7, highlight: yellow }]);
    await f.write(page, note, await f.formatOf(note.id), full);
    for (const direction of ['clear', 'restore']) {
      const { revision } = await f.server.scene(f.owner, f.boardId);
      const [id, batch] = [randomUUID(), randomUUID()];
      const operation = { id, kind: 'update', objectId: note.id, patch: { text: direction === 'clear' ? '' : note.text, tags: [], linkUrl: null } };
      older.send({ type: 'op-batch-sticky-clear', id: batch, draftScope: older.draftScope, operations: [operation],
        stickyClear: { direction, observedRevision: revision, items: [{ objectId: note.id, text: note.text, textFormat: base, tags: [], linkUrl: null }] } });
      const has = frame => frame.op?.id === id || frame.operations?.some(({ op }) => op.id === id) || frame.type === 'batch-error' && frame.id === batch;
      const answer = await page.next(has).catch(() => older.next(has));
      assert.notEqual(answer.type, 'batch-error', JSON.stringify(answer));
      if (direction === 'restore') assert.match(JSON.stringify(answer), new RegExp(yellow, 'u'));
    }
    assert.deepEqual(await f.formatOf(note.id), full);
  }
});

test('un surlignage qui ferait dépasser les limites du format ne bloque pas l’écriture de qui ne le voit pas', async t => {
  const note = sticky(0, 0, { text: 'ab'.repeat(200) });
  const f = await fixture(t, [note]);
  await f.write(await f.join(), note, null, marked(note.text, ...Array.from({ length: 100 }, (_, index) => [index * 4, index * 4 + 2, yellow])));
  const dense = format(note.text, Array.from({ length: 100 }, (_, index) => ({ start: index * 4 + 1, end: index * 4 + 3, bold: true })));
  await f.write(await f.join(undefined, olderFeatures), note, null, dense);
  assert.deepEqual(await f.formatOf(note.id), dense);
});

test('une plage retirée exprès ne revient pas avec l’annulation d’un visiteur, même si une autre reste', async t => {
  const note = sticky(0, 0, { text: 'un deux trois' });
  const f = await fixture(t, [note]);
  const page = await f.join();
  const full = marked(note.text, [3, 7, yellow], [8, 13, green]);
  await f.write(page, note, null, full);
  const guest = await f.server.guest(await f.server.link(f.owner, f.boardId));
  const createdRevision = await guest.generation(note.id);
  const text = 'un trois';
  const erased = await accepted(guest.edit([{ kind: 'text', objectId: note.id, createdRevision, expected: { text: note.text, format: null }, text, format: null }]));
  const left = await f.formatOf(note.id);
  assert.deepEqual(left, marked(text, [3, 8, green]));
  // Une autre plage s’ajoute, puis la première s’en va : il en reste une.
  const target = { ...note, text };
  await f.write(page, target, left, marked(text, [0, 2, blue], [3, 8, green]));
  await f.write(page, target, marked(text, [0, 2, blue], [3, 8, green]), marked(text, [0, 2, blue]));
  await accepted(guest.history('undo', erased.history.undo));
  assert.deepEqual(await f.formatOf(note.id), marked(note.text, [0, 2, blue]));
});
