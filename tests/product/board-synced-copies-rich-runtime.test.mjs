import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText, tableCellLimit } from '../../server/table-text.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

// Load the same CSV exporter as the board, with its extensionless Vite import resolved by Node.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const table = specifier === './table' && context.parentURL?.endsWith('/src/board-text-csv.ts');
    return nextResolve(table ? './table.ts' : specifier, context);
  },
});
const { boardTextCsv } = await import('../../src/board-text-csv.ts');
hook.deregister();

const boardPath = board => `/api/boards/${board.id}`;
const copiesPath = board => `${boardPath(board)}/synced-copies`;
const styles = { fill: '#e0f2e9', stroke: '#34645c', textColor: '#2e3958', strokeWidth: 3, fontSize: 19, opacity: 0.75 };

function sourceObject(type, text, fields = {}) {
  return { id: randomUUID(), type, x: 60, y: 80, w: 340, h: 260, ...(text !== undefined && { text }), ...fields };
}

function documentText(marker) {
  return encodeBoardDocument({ title: `${marker} & décisions`, blocks: [
    { id: 'document-block-local', kind: 'checklist', text: 'Relire <fiche>\nÉquipe', checked: true },
  ] });
}

function chartText(marker, value) {
  return encodeBoardChart({ kind: 'line', title: marker, series: 'Volume', unit: 'kg', rows: [{ label: 'Départ', value }, { label: 'Arrivée', value: 0 }] });
}

function codeText(marker) { return `  const libelle = "${marker} <objet>";\n\t// Affichage littéral`; }
function tableText(marker) { return serializeTableText([['Équipe', 'Décision'], [`=${marker}`, 'Rang\nactuel']]); }

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let service;
  t.after(async () => {
    try { await Promise.all(sockets.map(live => live.close())); }
    finally {
      try { await service?.close(); }
      finally { await database.close(); }
    }
  });
  service = await startServer(database.path, { secureCookies: false, staticDir: null });

  async function call(actor, path, { method = 'GET', body, pin = actor.id, tag, status = 200, code, headers } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000), headers: {
        'X-Canevif-Language': 'fr', Cookie: actor.cookie, ...headers, ...(pin && { 'X-Canevif-Account': pin }), ...(tag && { 'If-None-Match': tag }),
        ...(method !== 'GET' && { Origin: service.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const raw = await response.text();
    const data = raw ? JSON.parse(raw) : undefined;
    assert.equal(response.status, status, `${method} ${path} ${data?.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (code) assert.equal(data?.code, code);
    return { data, tag: response.headers.get('etag'), bytes: Buffer.byteLength(raw) };
  }

  async function board(owner, name) {
    return (await call(owner, '/api/boards', { method: 'POST', body: { name }, status: 201 })).data.board;
  }

  async function observe(actor, board) {
    const live = connectBoard(service.url, board.id, actor.cookie);
    sockets.push(live);
    const frames = [];
    live.socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, snapshot, frames };
  }

  const share = (owner, reader, board) => call(owner, `${boardPath(board)}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  const revoke = (owner, reader, board) => call(owner, `${boardPath(board)}/share?email=${encodeURIComponent(reader.email)}`, { method: 'DELETE' });
  return { call, board, share, revoke, observe, actor: name => account(service.url, name) };
}

async function commit(writer, operation, code) {
  const op = { id: randomUUID(), ...operation };
  assert.ok(writer.snapshot.draftScope);
  writer.live.send({ type: 'op', op, draftScope: writer.snapshot.draftScope });
  const applied = await writer.live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(applied.type, code ? 'error' : 'op', applied.code);
  if (code) assert.equal(applied.code, code);
  return applied;
}

async function link(f, owner, source, target, object, draftScope, code) {
  const id = randomUUID();
  const body = { id, sourceBoardId: source.id, sourceObjectId: object.id, draftScope, x: 104, y: 180 };
  const { data } = await f.call(owner, copiesPath(target), { method: 'POST', body, status: code ? 409 : 201, code });
  if (!code) assert.equal(data.copyId, id);
  return data;
}

function visibleCopy(id, source, object, fields) {
  return { id, source: { boardId: source.id, objectId: object.id }, content: {
    type: object.type, ...(object.text !== undefined && { text: object.text }), ...fields,
  } };
}

function assertNeutral(value, privateValues) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const fragment of privateValues) assert.ok(!serialized.includes(fragment), 'La cible révèle une valeur de l’original.');
}

test('each supported structured copy updates from its live original without changing the neutral target', { timeout: 24_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Nora Recette', 'Alex Deux tableaux', 'Lou Destination'].map(f.actor));
  const source = await f.board(owner, 'Classeur source réservé');
  const target = await f.board(owner, 'Tableau de synthèse privé');
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const [sourceWriter, targetWriter, targetWatcher] = await Promise.all([
    f.observe(owner, source), f.observe(owner, target), f.observe(targetOnly, target),
  ]);

  const formats = [
    ['document', documentText, documentText], ['chart', marker => chartText(marker, -4.125), marker => chartText(marker, 6.25)],
    ['code', codeText, codeText], ['table', tableText, tableText],
  ];
  const fixtures = formats.map(([type, originalText, updatedText], index) => {
    const first = `ORIGINAL-SAPHIR-${index}`;
    const second = `RÉVISION-MALACHITE-${index}`;
    const linkUrl = `https://example.test/source-privee-${index}`;
    const object = sourceObject(type, originalText(first), { ...styles, linkUrl, layer: index + 1 });
    return { object, updated: { ...object, text: updatedText(second) }, privateValues: [first, second, object.id, linkUrl] };
  });
  const privateValues = [source.id, source.name, ...fixtures.flatMap(item => item.privateValues)];
  const created = [];
  for (const { object } of fixtures) {
    assert.deepEqual((await commit(sourceWriter, { kind: 'create', object })).op.object, object);
    const placed = await link(f, owner, source, target, object, targetWriter.snapshot.draftScope);
    created.push(placed);
    const applied = await targetWatcher.live.next(event => event.type === 'op' && event.op.object?.id === placed.copyId);
    assert.deepEqual([applied.revision, applied.op.object.type, applied.op.object.text], [placed.revision, 'rect', 'Copie liée']);
    assertNeutral(applied, privateValues);
  }
  const ids = created.map(placed => placed.copyId);
  const opaque = ids.map(id => ({ id }));
  const expected = (index, key) => visibleCopy(ids[index], source, fixtures[index][key], styles);
  const initial = await f.call(reader, copiesPath(target));
  assert.match(initial.tag, /^"linked-[a-f\d]{64}"$/u);
  assert.deepEqual(initial.data, { copies: ids.map((_, index) => expected(index, 'object')) });
  const cacheHit = await f.call(reader, copiesPath(target), { tag: initial.tag, status: 304 });
  assert.equal(cacheHit.tag, initial.tag);
  assert.equal(cacheHit.bytes, 0);
  const otherActor = await f.call(targetOnly, copiesPath(target), { tag: initial.tag });
  assert.deepEqual(otherActor.data, { copies: opaque });
  assert.notEqual(otherActor.tag, initial.tag);
  const wrongPin = await f.call(reader, copiesPath(target), { pin: targetOnly.id, tag: initial.tag, status: 403, code: 'synced_copy_account_changed' });
  assert.equal(wrongPin.tag, null);

  const before = (await f.call(owner, boardPath(target))).data;
  await commit(targetWriter, { kind: 'update', objectId: ids[0], patch: { text: documentText('Écriture sur la cible') } }, 'synced_copy_read_only');
  for (const { object, updated } of fixtures) {
    await commit(sourceWriter, { kind: 'update', objectId: object.id, expectedText: object.text, patch: { text: updated.text } });
  }
  const updated = await f.call(reader, copiesPath(target), { tag: initial.tag });
  assert.deepEqual(updated.data, { copies: ids.map((_, index) => expected(index, 'updated')) });
  assert.notEqual(updated.tag, initial.tag);
  const after = (await f.call(owner, boardPath(target))).data;
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.objects, before.objects);
  assert.deepEqual(after.objects.map(({ id, type, text }) => ({ id, type, text })), ids.map(id => ({ id, type: 'rect', text: 'Copie liée' })));
  assertNeutral(after, privateValues);

  const { data: history } = await f.call(owner, `${boardPath(target)}/history`);
  assert.ok(history.history.length >= ids.length);
  assertNeutral(history, privateValues);
  const { data: { version } } = await f.call(owner, `${boardPath(target)}/versions`, {
    method: 'POST', body: { name: 'Version de la synthèse' }, status: 201,
  });
  const { data: preview } = await f.call(owner, `${boardPath(target)}/versions/${version.id}`);
  assert.deepEqual(preview.objects, before.objects);
  assertNeutral(preview, privateValues);
  const csv = boardTextCsv(after.objects);
  assert.equal(csv.match(/"Copie liée"/gu)?.length, ids.length);
  assertNeutral(csv, privateValues);
  const { data: { board: imported } } = await f.call(owner, '/api/boards/import', {
    method: 'POST', body: { name: 'Réimport de la scène neutre', objects: JSON.parse(JSON.stringify(after.objects)) }, status: 201,
  });
  assert.deepEqual((await f.call(owner, boardPath(imported))).data.objects, before.objects);
  assert.deepEqual((await f.call(owner, copiesPath(imported))).data, { copies: [] });
  const pong = once(targetWatcher.live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  targetWatcher.live.socket.ping();
  await pong;
  assertNeutral(targetWatcher.frames, privateValues);

  await f.revoke(owner, reader, source);
  const revoked = await f.call(reader, copiesPath(target), { tag: updated.tag });
  assert.deepEqual(revoked.data, { copies: opaque });
  assert.notEqual(revoked.tag, updated.tag);
  assertNeutral(revoked.data, privateValues);
  await f.share(owner, reader, source);
  const originalDocument = fixtures[0].object;
  await commit(sourceWriter, { kind: 'delete', objectId: originalDocument.id });
  await commit(sourceWriter, { kind: 'create', object: { ...originalDocument, text: documentText('Autre génération structurée') } });
  const surviving = { copies: [opaque[0], ...ids.slice(1).map((_, index) => expected(index + 1, 'updated'))] };
  assert.deepEqual((await f.call(reader, copiesPath(target))).data, surviving);

  await f.call(owner, `${boardPath(target)}/archive`, { method: 'POST' });
  await f.call(owner, copiesPath(target), { status: 404, code: 'board_not_found' });
  await f.call(owner, `${boardPath(target)}/restore`, { method: 'POST' });
  const restored = (await f.call(owner, boardPath(target))).data;
  assert.deepEqual(restored.objects, before.objects);
  assert.equal(restored.revision, before.revision);
  assertNeutral(restored, privateValues);
  await f.call(reader, copiesPath(target), { status: 404, code: 'board_not_found' });
  assert.deepEqual((await f.call(owner, copiesPath(target))).data, surviving);
});

test('a linked table keeps the cell colors and merges of its original', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.actor('Nora Couleurs');
  const [source, target] = await Promise.all([f.board(owner, 'Origine colorée'), f.board(owner, 'Copie colorée')]);
  const writer = await f.observe(owner, source);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const points = [{ x: 100 * 256 + 255, y: 0xff0000 }, { x: 0, y: -102 }];
  const object = sourceObject('table', tableText('Budget'), { points });
  await commit(writer, { kind: 'create', object });
  await link(f, owner, source, target, object, draftScope);
  const headers = { 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': '9', 'X-Canevif-Synced-Text-Formats': '1' };
  const read = (tag, options) => f.call(owner, copiesPath(target), { headers, tag, ...options });
  const first = await read();
  assert.deepEqual(first.data.materials.map(({ content }) => content.points), [points]);
  await read(first.tag, { status: 304 });
  await commit(writer, { kind: 'update', objectId: object.id, patch: { points: points.slice(0, 1) } });
  const next = await read(first.tag);
  assert.deepEqual(next.data.materials[0].content.points, points.slice(0, 1), 'a color change alone reaches the copy');
  const older = await f.call(owner, copiesPath(target));
  assert.equal(Object.hasOwn(older.data.copies[0].content, 'points'), false);
});

test('legacy table text stays readable and invalid structured envelopes remain unprojected', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.actor('Nora Grilles');
  const [source, target] = await Promise.all([f.board(owner, 'Origine des grilles'), f.board(owner, 'Copies des grilles')]);
  const writer = await f.observe(owner, source);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const plain = sourceObject('table', 'Ancienne grille sans enveloppe\nÉquipe');
  const blank = sourceObject('table');
  const cases = [
    'canevif/table\n[',
    'canevif/table\n[ ["Espaces non canoniques"] ]',
    `canevif/table\n${JSON.stringify([['a'.repeat(tableCellLimit + 1)]])}`,
    'canevif/table\n[[{"label":"Valeur imbriquée"}]]',
  ];

  const admitted = [];
  for (const object of [plain, blank]) {
    await commit(writer, { kind: 'create', object });
    const { copyId } = await link(f, owner, source, target, object, draftScope);
    admitted.push(visibleCopy(copyId, source, object));
  }
  for (const malformed of cases) {
    const object = sourceObject('table', malformed);
    await commit(writer, { kind: 'create', object });
    await link(f, owner, source, target, object, draftScope, 'synced_copy_source_unavailable');
  }
  const initial = await f.call(owner, copiesPath(target));
  assert.deepEqual(initial.data, { copies: admitted });
  assert.equal((await f.call(owner, boardPath(target))).data.revision, 2);

  await commit(writer, { kind: 'update', objectId: plain.id, expectedText: plain.text, patch: { text: cases[1] } });
  const redacted = await f.call(owner, copiesPath(target), { tag: initial.tag });
  assert.deepEqual(redacted.data, { copies: [{ id: admitted[0].id }, admitted[1]] });
  assert.notEqual(redacted.tag, initial.tag);
  const repaired = { ...plain, text: tableText('Grille canonique après correction') };
  await commit(writer, { kind: 'update', objectId: plain.id, expectedText: cases[1], patch: { text: repaired.text } });
  assert.deepEqual((await f.call(owner, copiesPath(target), { tag: redacted.tag })).data, {
    copies: [visibleCopy(admitted[0].id, source, repaired), admitted[1]],
  });
  assert.equal((await f.call(owner, boardPath(target))).data.revision, 2);
});
