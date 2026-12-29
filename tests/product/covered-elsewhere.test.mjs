import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { confirmArchives, reads } from '../../server/board-reads.mjs';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const object = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });
const kinds = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };

async function fixture(t, objects, stickyTags) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, editor] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  async function call(actor, path, { method = 'GET', body, headers, status = 200 } = {}) {
    const response = await request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers } });
    assert.equal(response.status, status, `${method} ${path} ${response.data?.code ?? ''} ${response.data?.message ?? ''}`);
    return response.data;
  }
  const { board: { id: source } } = await call(owner, '/api/boards/import', { method: 'POST', status: 201,
    body: stickyTags ? { format: 'canevif-board', version: 3, name: 'Origine', scene: { objects, textFormats: [], gridAreas: [], stickyTags,
      textBackgrounds: objects.filter(({ type }) => type === 'text').map(({ id }) => ({ objectId: id, color: '#fff2a8' })) } } : { name: 'Origine', objects } });
  const path = `/api/boards/${source}`;
  await call(owner, `${path}/share`, { method: 'POST', body: { email: editor.email, role: 'editor' } });
  const outline = `${path}/presentation-outline`;
  async function pin(step) {
    const [plan, scene] = [await call(owner, outline, { headers: kinds }), await call(owner, path)];
    await call(owner, outline, { method: 'PATCH', headers: kinds, body: { action: 'add', objectId: step.id, kind: step.type,
      observedRevision: scene.revision, expectedVersion: plan.outline.version, draftScope: scene.draftScope } });
  }
  async function cover(action, step) {
    const [plan, scene] = [await call(owner, outline, { headers: kinds }), await call(owner, path)];
    const { generation } = plan.outline.steps.find(({ id }) => id === step.id);
    await call(owner, `${outline}/covers`, { method: 'PATCH', body: { action, objectId: step.id, generation, draftScope: scene.draftScope } });
  }
  const sql = work => { const db = new DatabaseSync(database.path); try { return work(db); } finally { db.close(); } };
  return { app, database, sql, owner, editor, call, path, source, pin, cover };
}

test('a hidden step stays hidden in the linked copies of another board, and comes back when shown', async t => {
  const step = object('sticky', 'Réponse attendue');
  const table = object('table', 'A\tB', { x: 900 });
  const area = object('frame', 'Zone', { x: 2000, w: 900, h: 700 });
  const inside = object('sticky', 'Réponse rangée', { x: 2050, y: 100, frameParentId: area.id });
  const beside = object('sticky', 'Énoncé', { x: 2400, y: 100, frameParentId: area.id });
  const f = await fixture(t, [step, table, area, inside, beside]);
  for (const item of [step, table, inside]) await f.pin(item);
  const { board: target } = await f.call(f.owner, '/api/boards', { method: 'POST', body: { name: 'Copies' }, status: 201 });
  const path = `/api/boards/${target.id}`;
  await f.call(f.owner, `${path}/share`, { method: 'POST', body: { email: f.editor.email, role: 'editor' } });
  const copies = {};
  for (const [name, item] of Object.entries({ step, table, area })) {
    const { draftScope } = await f.call(f.owner, path);
    copies[name] = (await f.call(f.owner, `${path}/synced-copies`, { method: 'POST', status: 201,
      body: { id: randomUUID(), sourceBoardId: f.source, sourceObjectId: item.id, draftScope, x: 0, y: 0 } })).copyId;
  }
  const read = (actor, headers = compact) => f.call(actor, `${path}/synced-copies`, { headers });
  const compact = { 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': '11', 'X-Canevif-Synced-Text-Formats': '1' };
  const grid = (actor, status) => f.call(actor, `${path}/synced-copies/${copies.table}?view=table`, { status });
  const words = async (actor, headers) => JSON.stringify(await read(actor, headers));
  for (const text of ['Réponse attendue', 'A\\tB', 'Réponse rangée', 'Énoncé']) assert.ok((await words(f.editor)).includes(text), text);
  await grid(f.editor, 200);

  for (const item of [step, table, inside]) await f.cover('hide', item);
  for (const actor of [f.owner, f.editor]) for (const headers of [{}, compact]) {
    const text = await words(actor, headers);
    for (const hidden of ['Réponse attendue', 'A\\tB', 'Réponse rangée']) assert.ok(!text.includes(hidden), hidden);
  }
  assert.ok((await words(f.editor)).includes('Énoncé'));
  await grid(f.editor, 404);
  const elsewhere = status => f.call(f.editor, `${path}/synced-copies/${copies.step}`, { status });
  await elsewhere(404);

  await f.cover('reveal', step);
  await f.cover('reveal', table);
  assert.ok((await words(f.editor)).includes('Réponse attendue'));
  await grid(f.editor, 200);
  await elsewhere(200);
});

test('hidden matches do not crowd visible ones out of a search', async t => {
  const area = object('frame', 'Zone', { x: 0, y: 0, w: 4000, h: 4000 });
  const visible = object('sticky', 'Mot cherché ancien', { x: 9000 });
  const f = await fixture(t, [visible, area, ...Array.from({ length: 40 }, (_, index) => object('sticky', `Mot cherché ${index}`, { x: 100, y: 60 * index, h: 50 }))]);
  await f.pin(area);
  const search = async () => (await f.call(f.editor, '/api/search', { method: 'POST', body: { query: 'cherché' } })).results.map(({ sourceId }) => sourceId);
  assert.equal((await search()).length, 30);
  await f.cover('hide', area);
  assert.deepEqual(await search(), [visible.id]);
});

test('the inbox names a hidden step without its card or comment', async t => {
  const card = object('card', 'Carte réponse');
  const free = object('sticky', 'Hors étape', { x: 900 });
  const f = await fixture(t, [card, free]);
  await f.pin(card);
  const comment = (place, body) => f.call(f.owner, `${f.path}/comments`, { method: 'POST', status: 201, body: { ...place, text: body, mentions: [f.editor.id] } });
  await comment({ objectId: card.id }, 'Mot sur la carte');
  await comment({ position: { x: 60, y: 60 } }, 'Mot sur la toile');
  await comment({ objectId: free.id }, 'Mot ailleurs');
  const inbox = async () => (await f.call(f.editor, '/api/notifications')).notifications.map(({ snippet, concealed }) => [snippet, concealed]).sort();
  const open = [['Mot ailleurs', undefined], ['Mot sur la carte', undefined], ['Mot sur la toile', undefined]];
  assert.deepEqual(await inbox(), open);
  const search = async (actor, query) => (await f.call(actor, '/api/search', { method: 'POST', body: { query } })).results.length;
  assert.equal(await search(f.editor, 'réponse'), 1);
  assert.equal(await search(f.editor, 'Mot'), 3);
  await f.cover('hide', card);
  assert.equal(await search(f.editor, 'réponse'), 0);
  assert.equal(await search(f.editor, 'Mot'), 1);
  assert.equal(await search(f.owner, 'réponse'), 1);
  assert.deepEqual(await inbox(), [['Contenu masqué', true], ['Contenu masqué', true], ['Mot ailleurs', undefined]]);
  await f.cover('reveal', card);
  assert.deepEqual(await inbox(), open);
});

test('a copy keeps hidden steps hidden, and an archive leaves them behind for who cannot show them', async t => {
  const zone = object('frame', 'Zone', { x: 2000, w: 900, h: 700 });
  const inside = object('sticky', 'Réponse rangée', { x: 2050, y: 100, frameParentId: zone.id });
  const step = object('sticky', 'Réponse attendue', { groupId: null });
  const shown = object('sticky', 'Énoncé', { x: 600 });
  const link = { id: randomUUID(), type: 'connector', x: 220, y: 100, w: 380, h: 0, fromId: step.id, toId: shown.id, text: 'mène à la réponse' };
  delete step.groupId;
  const f = await fixture(t, [step, shown, link, zone, inside]);
  for (const item of [step, zone]) { await f.pin(item); await f.cover('hide', item); }
  const version = await f.call(f.owner, `${f.path}/versions`, { method: 'POST', body: { name: 'Avant' }, status: 201 });
  const covered = async (actor, id) => (await f.call(actor, `/api/boards/${id}`)).outlineCovers?.map(cover => cover.id).sort() ?? [];
  const hidden = [step.id, zone.id].sort();
  assert.deepEqual(await covered(f.owner, f.source), hidden);

  // Dupliquer et rouvrir une version reviennent au propriétaire, qui voit ces étapes : elles suivent, masquées.
  const { board: copy } = await f.call(f.owner, `${f.path}/duplicate`, { method: 'POST', body: { name: 'Copie' }, status: 201 });
  const { board: reopened } = await f.call(f.owner, `${f.path}/versions/${version.version.id}`, { method: 'POST', body: { name: 'Rouverte' }, status: 201 });
  for (const { id } of [copy, reopened]) {
    await f.call(f.owner, `/api/boards/${id}/share`, { method: 'POST', body: { email: f.editor.email, role: 'editor' } });
    assert.deepEqual(await covered(f.editor, id), hidden);
  }
  await f.call(f.editor, `${f.path}/duplicate`, { method: 'POST', body: { name: 'Non' }, status: 403 });

  const headers = { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Text-Highlights': '1',
    'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Cell-Formats': '1' };
  const archive = actor => f.call(actor, `${f.path}/native-archive`, { headers });
  const mine = await archive(f.owner);
  assert.deepEqual([mine.hiddenSteps.toSorted(), mine.omittedSteps, mine.objects.length], [hidden, undefined, 5]);
  const theirs = await archive(f.editor);
  assert.deepEqual([theirs.hiddenSteps, theirs.omittedSteps, theirs.objects.map(({ id }) => id)], [undefined, 2, [shown.id]]);
  for (const secret of ['Réponse', 'mène', step.id, zone.id, inside.id]) assert.equal(JSON.stringify(theirs).includes(secret), false, secret);

  const scene = { objects: mine.objects, textFormats: mine.textFormats, gridAreas: mine.gridAreas, hiddenSteps: mine.hiddenSteps };
  const importing = (hiddenSteps, status) => f.call(f.owner, '/api/boards/import', { method: 'POST', status,
    body: { format: 'canevif-board', version: 3, name: 'Importée', scene: { ...scene, hiddenSteps } } });
  const { board: imported } = await importing(mine.hiddenSteps, 201);
  assert.deepEqual(await covered(f.owner, imported.id), hidden);
  for (const wrong of [['inconnu'], [step.id, step.id], 'tout']) await importing(wrong, 400);

  // Supprimée depuis, l’étape masquée revient masquée avec la version d’avant.
  const live = connectBoard(f.app.url, f.source, f.owner.cookie);
  t.after(() => live.close());
  await live.open;
  const id = randomUUID();
  live.send({ type: 'op', draftScope: (await f.call(f.owner, f.path)).draftScope, op: { id, kind: 'delete', objectId: step.id } });
  await live.next(message => message.op?.id === id);
  const { board: later } = await f.call(f.owner, `${f.path}/versions/${version.version.id}`, { method: 'POST', body: { name: 'Plus tard' }, status: 201 });
  assert.deepEqual(await covered(f.owner, later.id), hidden);
});

test('a version that would bring back too many hidden steps is refused, not opened uncovered', async t => {
  const notes = Array.from({ length: 201 }, (_, index) => object('sticky', `Réponse ${index}`, { x: index * 220 }));
  const f = await fixture(t, notes);
  const { version } = await f.call(f.owner, `${f.path}/versions`, { method: 'POST', body: { name: 'Avant' }, status: 201 });
  f.sql(db => {
    const steps = db.prepare('SELECT id, created_revision AS generation FROM board_objects WHERE board_id = ?').all(f.source).map(step => ({ ...step, kind: 'sticky', hidden: true }));
    db.prepare(`INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)`).run(f.source, JSON.stringify(steps));
    db.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ?').run(f.source);
  });
  const count = async () => (await f.call(f.owner, '/api/boards')).boards.length;
  const before = await count();
  assert.equal((await f.call(f.owner, `${f.path}/versions/${version.id}`, { method: 'POST', body: { name: 'Rouverte' }, status: 409 })).code, 'version_hidden_limit');
  assert.equal(await count(), before);
});

test('a step hidden while a large copy is being made stops the copy', async t => {
  const notes = Array.from({ length: 600 }, (_, index) => object('sticky', `Réponse ${index}`, { x: index * 220 }));
  const f = await fixture(t, notes);
  const { version } = await f.call(f.owner, `${f.path}/versions`, { method: 'POST', body: { name: 'Avant' }, status: 201 });
  f.sql(db => {
    const { generation } = db.prepare('SELECT created_revision AS generation FROM board_objects WHERE board_id = ? AND id = ?').get(f.source, notes[0].id);
    const steps = JSON.stringify([{ id: notes[0].id, generation, kind: 'sticky', hidden: true }]);
    // Le masquage tombe entre la lecture du tableau et la parution de la copie.
    db.exec(`CREATE TRIGGER masquage AFTER INSERT ON boards WHEN NEW.archived = 2 BEGIN
      INSERT INTO board_presentation_outlines (board_id, steps) VALUES ('${f.source}', '${steps}') ON CONFLICT (board_id) DO UPDATE SET steps = excluded.steps; END`);
  });
  // Par parts, comme le font les postes du service.
  const store = createStore(f.database.path);
  try {
    for (const copy of [() => store.duplicateBoard(f.source, f.owner.id, 'Copie', undefined, {}, true),
      () => store.versions.restore(f.source, f.owner.id, version.id, 'Rouverte', undefined, undefined, true)]) {
      assert.throws(copy, { status: 409, code: 'board_copy_step_hidden' });
      f.sql(db => db.exec('DELETE FROM board_presentation_outlines'));
    }
  } finally { store.close(); }
  assert.equal((await f.call(f.owner, '/api/boards')).boards.length, 1);
});

test('an archive names neither the hidden parent of a node nor a tag only hidden notes carry', async t => {
  const node = (text, mindMapParentId, fields) => object('rect', text, { shape: 'rounded-rectangle', mindMapParentId, h: 56, ...fields });
  const zone = object('frame', 'Zone', { x: 0, y: 0, w: 300, h: 300 });
  const root = node('Sujet', null, { frameParentId: zone.id });
  const child = node('Branche', root.id, { x: 400 });
  const words = object('text', 'Mots', { x: 50, y: 200, h: 40, frameParentId: zone.id });
  const note = object('sticky', 'Réponse', { x: 900, tags: ['Secrète'] });
  const other = object('sticky', 'Énoncé', { x: 1300, tags: ['Commune'] });
  const f = await fixture(t, [zone, root, words, child, note, other], [{ label: 'Secrète', color: '#e5484d' }, { label: 'Commune', color: '#3b82f6' }]);
  for (const item of [zone, note]) { await f.pin(item); await f.cover('hide', item); }
  const archive = await f.call(f.editor, `${f.path}/native-archive`, { headers: { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Text-Highlights': '1',
    'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Cell-Formats': '1' } });
  assert.deepEqual(archive.objects.map(({ id }) => id).sort(), [child.id, other.id].sort());
  assert.deepEqual(archive.stickyTags.map(({ label }) => label), ['Commune']);
  for (const secret of [zone.id, root.id, words.id, note.id, 'Secrète']) assert.equal(JSON.stringify(archive).includes(secret), false, secret);
});

test('the archive of several boards leaves hidden steps behind for who cannot show them, and says how many', async t => {
  const zone = object('frame', 'Zone', { x: 2000, w: 900, h: 700 });
  const inside = object('sticky', 'Réponse rangée', { x: 2050, y: 100, frameParentId: zone.id });
  const step = object('sticky', 'Réponse attendue'), shown = object('sticky', 'Énoncé', { x: 600 });
  const f = await fixture(t, [step, shown, zone, inside]);
  for (const item of [step, zone]) { await f.pin(item); await f.cover('hide', item); }
  const { board: { id: other } } = await f.call(f.owner, '/api/boards/import', { method: 'POST', status: 201, body: { name: 'Autre', objects: [object('sticky', 'Libre')] } });
  await f.call(f.owner, `/api/boards/${other}/share`, { method: 'POST', body: { email: f.editor.email, role: 'editor' } });
  const pack = async actor => {
    const response = await fetch(`${f.app.url}/api/boards/native-archive-batch`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: actor.cookie, 'X-Canevif-Account': actor.id }, body: JSON.stringify({ boardIds: [f.source, other] }) });
    assert.equal(response.status, 200);
    const files = Object.values(unzipSync(new Uint8Array(await response.arrayBuffer()))).map(file => JSON.parse(strFromU8(file)));
    return { omitted: response.headers.get('x-canevif-omitted-steps'), files };
  };
  const mine = await pack(f.owner);
  assert.deepEqual([mine.omitted, mine.files[0].scene.objects.length, mine.files[0].scene.hiddenSteps.length], [null, 4, 2]);
  const theirs = await pack(f.editor);
  assert.deepEqual([theirs.omitted, theirs.files[0].scene.objects.map(({ id }) => id), theirs.files[1].scene.objects.length], ['2', [shown.id], 1]);
  for (const secret of ['Réponse', step.id, zone.id, inside.id]) assert.equal(JSON.stringify(theirs.files).includes(secret), false, secret);
  // Le fichier reçu s’importe encore.
  await f.call(f.editor, '/api/boards/import', { method: 'POST', status: 201, body: theirs.files[0] });
});

test('an archive prepared before a cover, or a right, changed is not sent', () => {
  let veil = 'avant';
  const store = { exportVeil: () => veil, requireNativeArchiveBatch: () => {} };
  const asked = { boardIds: ['a', 'b'], boardId: 'a', userId: 'lou' };
  reads.archive.confirm(store, asked, { veil });
  confirmArchives(store, asked, { veils: [veil, veil] });
  veil = 'après';
  assert.throws(() => reads.archive.confirm(store, asked, { veil: 'avant' }), { code: 'read_interrupted' });
  assert.throws(() => confirmArchives(store, asked, { veils: ['après', 'avant'] }), { code: 'read_interrupted' });
});
