import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { deletedObjectRecoveryWindowMs } from '../../server/deleted-objects.mjs';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { copyOperationId } from '../../server/participant-tools.mjs';
import { createStore } from '../../server/store.mjs';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const capabilities = ['richText', 'richTextLists', 'richTextLinks', 'richTextCells', 'richTextCellLists', 'richTextCellLinks',
  'richCopy', 'gridAreaCopy', 'gridAreaCut'];
const fields = ['text', 'date', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
fields[3].formula = [{ fieldId: fields[2].id }, '*', { constant: '2' }];
const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
const text = serializeTableText([['Tâche', 'Échéance', 'Jours', 'Double'], ['Dessiner', '2027-01-04', '3', '6'], ['Relire', '', '1', '2']]);
const bold = (basis, start = 0) => ({ basis, runs: [{ start, end: 4, bold: true }] });
const cells = { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[0].id, format: bold('Dessiner') }] };
const table = { id: 'tableau', type: 'table', x: 100, y: 100, w: 400, h: 200, text };
const note = { id: 'post-it', type: 'sticky', x: 600, y: 100, w: 120, h: 90, text: 'Note soulignée' };
const noteFormat = { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 4, underline: true }] } };
const described = (objectId = table.id) => ({ objectId, fields, rowLayout, format: cells });
const pin = actor => ({ 'X-Canevif-Account': actor.id });

function batch(kind, scope, objects, type, rest) {
  const operations = objects.map(object => ({ id: randomUUID(), kind, ...(kind === 'create' ? { object } : { objectId: object.id }) }));
  return { type, id: operations[0].id, draftScope: scope, operations, ...rest };
}
const create = (scope, objects, tables, rest = {}, type = 'op-batch-create-rich-text') => batch('create', scope, objects, type,
  { textFormats: [], ...(tables && { tables }), ...rest });
const remove = (scope, observedRevision, objects, tables, rest = {}, type = 'op-batch-delete-rich-text') => batch('delete', scope, objects, type,
  { expectedScene: { observedRevision, objects, textFormats: [], ...(tables && { tables }), ...rest } });

async function fixture(t) {
  const database = await temporaryDatabase();
  let time = Date.now();
  const now = () => time;
  const options = { staticDir: null, versionOptions: { now }, deletedObjectOptions: { now } };
  let app = await startServer(database.path, options);
  const sockets = new Set();
  async function stop() {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally { sockets.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method, body, headers) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { ...pin(actor), ...headers } });
  const { data: { board } } = await call(owner, '/api/boards', 'POST', { name: 'Copies de tableaux' });
  const path = '/api/boards/' + board.id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function connect(actor, names = capabilities) {
    const client = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...names.map(name => [name, '1'])]);
    sockets.add(client);
    const frames = [];
    client.socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    async function reply(packet) {
      client.send(packet);
      await client.next(message => (message.type === 'op' && message.op.id === packet.id) || (message.type === 'batch-error' && message.id === packet.id));
      return frames.find(message => (message.type === 'ops' && message.operations[0]?.op.id === packet.id)
        || (message.type === 'batch-error' && message.id === packet.id));
    }
    return { client, snapshot, scope: snapshot.draftScope,
      async publish(packet) {
        const answer = await reply(packet);
        assert.equal(answer.type, 'ops', `${answer.code} ${answer.message}`);
        return answer.operations;
      },
      async refused(packet, code) {
        const answer = await reply(packet);
        assert.equal(answer.type, 'batch-error');
        assert.equal(answer.code, code, answer.message);
      },
      received: packet => client.next(message => message.type === 'op' && message.op.id === packet.operations[0].id),
    };
  }
  async function readFields(id) {
    const { status, data } = await call(owner, `${path}/table-fields/${id}`, 'GET', undefined, { 'X-Canevif-Table-Relations': '1' });
    assert.equal(status, 200, data.code);
    return data;
  }
  const objects = async () => (await call(owner, path)).data.objects;
  return { database, owner, editor, viewer, path, call, connect, readFields, objects,
    /** Ce qu’un tableau garde vraiment : colonnes par HTTP, mises en forme par une nouvelle connexion. */
    async stored(id) {
      const { snapshot } = await connect(owner);
      const { fields: columns, rowLayout: rows } = await readFields(id);
      const format = snapshot.tableTextFormats.find(entry => entry.objectId === id)?.format;
      assert.deepEqual(snapshot.tableLayouts.find(entry => entry.objectId === id),
        columns ? { objectId: id, fields: columns, ...(rows && { rowLayout: rows }) } : undefined);
      return { objectId: id, fields: columns, ...(rows && { rowLayout: rows }), ...(format && { format }) };
    },
    rows(sql, ...values) {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try { return db.prepare(sql).all(...values); } finally { db.close(); }
    },
    async restart() { await stop(); app = await startServer(database.path, options); },
    /** Le ménage que le serveur fait de lui-même toutes les quelques minutes. */
    async prune() {
      await stop();
      const store = createStore(database.path, {}, {}, { now });
      try { store.pruneDeletedObjects(); } finally { store.close(); }
    },
    /** Deux ouvertures à la même révision ne relisent les colonnes qu’une fois. */
    async same() {
      await stop();
      const store = createStore(database.path, {}, {}, { now });
      try {
        const read = () => store.boardTableLayoutsForSnapshot(board.id, store.snapshot(board.id, owner.id).objects);
        assert.equal(read(), read());
      } finally { store.close(); }
    },
    advance(ms) { time += ms; },
  };
}

test('un tableau copié avec d’autres objets garde ses colonnes, ses lignes et ses cellules mises en forme', async t => {
  const f = await fixture(t);
  const [author, peer, old] = await Promise.all([f.connect(f.owner), f.connect(f.editor), f.connect(f.editor, ['richText', 'richCopy'])]);
  assert.deepEqual(author.snapshot.tableLayouts, [], 'La page sait que le serveur accepte les tableaux.');
  assert.equal(Object.hasOwn(old.snapshot, 'tableLayouts'), false);

  const copy = create(author.scope, [table, note], [described()], { textFormats: [{ objectId: note.id, format: noteFormat }] });
  const [created, second] = await author.publish(copy);
  assert.deepEqual(created.tableFields, { generation: created.revision, fields });
  assert.deepEqual(created.tableRowLayout, rowLayout);
  assert.deepEqual(created.tableTextFormat, cells);
  assert.deepEqual(second.textFormat, noteFormat);
  assert.equal(Object.hasOwn(second, 'tableTextFormat'), false);
  assert.deepEqual((await peer.received(copy)).tableTextFormat, cells, 'Les autres personnes le reçoivent en même temps.');
  const legacy = await old.received(copy);
  assert.equal(legacy.op.object.text, text);
  assert.equal(Object.hasOwn(legacy, 'tableTextFormat'), false, 'Une page sans cellules enrichies reçoit seulement le texte.');

  assert.deepEqual(await f.stored(table.id), described());
  await f.restart();
  assert.deepEqual(await f.stored(table.id), described());

  // Une confirmation perdue : la même commande ne crée rien de plus.
  const again = await f.connect(f.owner);
  again.client.send({ ...copy, draftScope: again.scope });
  assert.equal((await again.client.next(message => message.type === 'ack' && message.opId === copy.id)).revision, created.revision);
  assert.equal((await f.objects()).length, 2);
});

test('un tableau sans mise en forme garde ses colonnes, et un tableau sans type reste simple', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const plain = { ...table, id: 'simple', y: 400 };
  const columnsOnly = { objectId: table.id, fields };
  const [first, second] = await author.publish(create(author.scope, [table, plain], [columnsOnly]));
  assert.deepEqual(first.tableFields, { generation: first.revision, fields });
  assert.equal(Object.hasOwn(first, 'tableTextFormat'), false);
  assert.equal(Object.hasOwn(second, 'tableFields'), false);
  assert.deepEqual(await f.stored(table.id), columnsOnly);
  assert.deepEqual(await f.stored(plain.id), { objectId: plain.id, fields: null });

  await author.publish(remove(author.scope, second.revision, [plain, table], [columnsOnly]));
  assert.deepEqual(await f.objects(), []);
});

test('une description inexacte ne crée aucun objet', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const wrong = [
    [], [described(), described()], [described(note.id)], [described('absent')], [{ ...described(), surplus: true }],
    [{ ...described(), fields: null }], [{ ...described(), fields: fields.slice(1) }],
    [{ ...described(), rowLayout: { ...rowLayout, ids: rowLayout.ids.slice(1) } }],
    [{ objectId: table.id, fields, format: cells }],
    [{ ...described(), format: { version: 1, cells: [{ ...cells.cells[0], format: bold('Autre texte') }] } }],
    [{ ...described(), fields: fields.with(0, { ...fields[0], kind: 'decimal' }) }], 'tableau', null,
    JSON.parse(`[{"objectId":"${table.id}","fields":${JSON.stringify(fields)},"__proto__":{"format":${JSON.stringify(cells)}}}]`),
  ];
  for (const tables of wrong) {
    const copy = create(author.scope, [table, note], undefined);
    author.client.send({ ...copy, tables });
    const answer = await author.client.next(message => (message.type === 'batch-error' && message.id === copy.id) || (message.type === 'op' && message.op.id === copy.id));
    assert.equal(answer.type, 'batch-error', JSON.stringify(tables));
    assert.equal(answer.code, 'invalid_request', JSON.stringify(tables));
  }
  assert.deepEqual(await f.objects(), []);

  const reader = await f.connect(f.viewer);
  assert.equal(reader.scope, undefined);
  await reader.refused(create(author.scope, [table], [described()]), 'write_scope_changed');
  assert.deepEqual(await f.objects(), []);
});

test('un lot refusé compte dans le débit de sa connexion, puis elle reprend', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const many = Array.from({ length: 200 }, (_, index) => ({ ...table, id: `tableau-${index}` }));
  const tables = many.map(({ id }) => ({ objectId: id, fields }));
  const wrong = [...tables.slice(1), { ...tables.at(-1), fields: fields.slice(1) }];
  // Dix lots d’un coup : même à cheval sur deux secondes, cinq tombent dans la même.
  const packets = Array.from({ length: 10 }, () => create(author.scope, many, wrong));
  for (const packet of packets) author.client.send(packet);
  const codes = await Promise.all(packets.map(async ({ id }) => (await author.client.next(message => message.type === 'batch-error' && message.id === id)).code));
  assert.equal(codes[0], 'invalid_request');
  assert.ok(codes.includes('rate_limited'), codes.join(' '));
  const copy = create(author.scope, [table, note], [described()]);
  for (let answer; answer?.type !== 'op';) {
    answer = await author.client.answer(copy, message => message.type === 'batch-error' || message.op?.id === copy.id);
    if (answer.type !== 'op') assert.equal(answer.code, 'rate_limited');
    await setTimeout(100);
  }
  assert.equal((await f.objects()).length, 2);
});

test('trop de colonnes à la fois : le tableau blanc s’ouvre sans elles, et rien ne se perd', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const rows = Array.from({ length: 23 }, (_, index) => [`Tâche ${index}`, '']);
  const columns = [{ id: randomUUID(), kind: 'text' }, { id: randomUUID(), kind: 'date' }];
  const heavy = id => {
    const lines = rows.map(() => randomUUID());
    return [{ ...table, id, text: serializeTableText([['Tâche', 'Échéance'], ...rows]) },
      { objectId: id, fields: columns, rowLayout: { ids: lines, edges: lines.flatMap((line, index) => lines.slice(index + 1).map(next => [line, next])) } }];
  };
  const fill = async (group, count = 20) => {
    const entries = Array.from({ length: count }, (_, index) => heavy(`${group}-${index}`));
    await author.publish(create(author.scope, entries.map(([object]) => object), entries.map(([, described]) => described)));
  };
  for (const group of ['a', 'b', 'c']) await fill(group);
  assert.equal((await f.connect(f.editor)).snapshot.tableLayouts.length, 60);
  for (const group of ['d', 'e', 'f']) await fill(group);
  const late = await f.connect(f.editor);
  assert.equal(late.snapshot.objects.length, 120);
  assert.equal(Object.hasOwn(late.snapshot, 'tableLayouts'), false);
  assert.equal((await f.readFields('a-0')).rowLayout.edges.length, 253);
  await late.publish(create(late.scope, [note]));
  await f.same();
});

test('annuler une copie que quelqu’un a vraiment changée depuis la laisse en place', async t => {
  const f = await fixture(t);
  const [author, peer] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const [{ revision }] = await author.publish(create(author.scope, [table], [{ objectId: table.id, fields, rowLayout }]));
  const guard = { generation: revision, fields, rowLayout };
  const renamed = fields.with(1, { ...fields[1], kind: 'text' });
  const change = { id: randomUUID(), kind: 'update', objectId: table.id, patch: { text, tableFields: renamed, tableRowLayout: rowLayout },
    expectedText: text, expectedTableFields: guard };
  peer.client.send({ type: 'op', draftScope: peer.scope, op: change });
  assert.equal((await author.client.next(message => message.op?.id === change.id)).tableFields.fields[1].kind, 'text');
  await author.refused(remove(author.scope, revision, [table], [{ objectId: table.id, fields, rowLayout }]), 'rich_text_changed');
  assert.deepEqual(await f.stored(table.id), { objectId: table.id, fields: renamed, rowLayout });

  // Verrouillé, il ne part pas non plus, même décrit exactement.
  const lock = { id: randomUUID(), kind: 'update', objectId: table.id, patch: { locked: true } };
  peer.client.send({ type: 'op', draftScope: peer.scope, op: lock });
  const locked = await author.client.next(message => message.op?.id === lock.id);
  await author.refused(remove(author.scope, locked.revision, [{ ...table, locked: true }], [{ objectId: table.id, fields: renamed, rowLayout }]), 'object_locked');
});

test('une personne qui ne modifie plus le tableau blanc, ou qui vise un autre, ne copie aucun tableau', async t => {
  const f = await fixture(t);
  const [author, member] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const { data: { board: other } } = await f.call(f.editor, '/api/boards', 'POST', { name: 'Autre' });
  const { data: { draftScope } } = await f.call(f.editor, '/api/boards/' + other.id);
  assert.ok(draftScope && draftScope !== member.scope);
  await member.refused(create(draftScope, [table], [described()]), 'write_scope_changed');
  assert.equal((await f.call(f.owner, f.path + '/share', 'POST', { email: f.editor.email, role: 'viewer' })).status, 200);
  const copy = create(member.scope, [table], [described()]);
  const closed = new Promise(resolve => member.client.socket.once('close', resolve));
  if (member.client.socket.readyState === 1) {
    member.client.send(copy);
    await Promise.race([closed, member.client.next(message => message.type === 'batch-error' && message.id === copy.id)]);
  }
  assert.deepEqual(await f.objects(), []);
  await author.publish(create(author.scope, [table], [described()]));
});

test('annuler une copie retire le tableau, sauf si quelqu’un l’a changé depuis', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const copies = [table, note];
  const formats = { textFormats: [{ objectId: note.id, format: noteFormat }] };
  const undo = (revision, tables = [described()]) => remove(author.scope, revision, [note, table], tables, formats);
  const created = await author.publish(create(author.scope, copies, [described()], formats));
  const { revision } = created.at(-1);

  await author.refused(undo(revision, null), 'rich_text_changed');
  await author.refused(undo(revision, [{ objectId: table.id, fields, rowLayout }]), 'rich_text_changed');
  await author.refused(undo(revision, [{ ...described(), fields: fields.with(1, { ...fields[1], kind: 'text' }) }]), 'rich_text_changed');
  assert.equal((await f.objects()).length, 2);

  // Seule la commande qui prouve ce que l’auteur voyait peut retirer des cellules mises en forme.
  const plain = { id: randomUUID(), kind: 'delete', objectId: table.id };
  author.client.send({ type: 'op', draftScope: author.scope, op: plain });
  assert.equal((await author.client.next(message => message.opId === plain.id)).code, 'rich_cell_edit_required');

  await author.publish(undo(revision));
  assert.deepEqual(await f.objects(), []);
});

test('annuler une copie n’emporte pas l’affichage que quelqu’un lui a choisi', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const [{ revision }] = await author.publish(create(author.scope, [table], [described()]));
  const shared = await f.call(f.owner, `${f.path}/table-shared-view/${table.id}?generation=${revision}`, 'PUT', {
    draftScope: author.scope, expectedTag: null, view: { version: 1, name: 'À trier', basis: 'fields', settings: {
      query: '', filterColumn: null, filterMode: 'all', rules: [], order: fields.map(({ id }) => id), hidden: [],
      sortColumn: fields[1].id, sortDirection: 'asc', groupColumn: null,
      presentation: { mode: 'timeline', title: fields[0].id, start: fields[1].id, end: null, scale: 'month', anchor: '2027-01-01' } } } });
  assert.equal(shared.status, 200, shared.data.message);
  await author.refused(remove(author.scope, revision, [table], [described()]), 'rich_copy_referenced');
  assert.deepEqual(await f.stored(table.id), described());
});

test('un tableau mis en forme se retire avec la sélection, puis revient entier', async t => {
  const f = await fixture(t);
  const [author, peer] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const formats = { textFormats: [{ objectId: note.id, format: noteFormat }] };
  await author.publish(create(author.scope, [table, note], [described()], formats));
  const revision = async () => (await f.call(f.owner, f.path)).data.revision;
  const removal = async (tables = [described()]) => remove(author.scope, await revision(), [note, table], tables,
    { ...formats, requireRecovery: true }, 'op-batch-remove-with-text-formats');
  const restore = (deletion, tables = [described()]) => create(author.scope, [table, note], tables, { ...formats,
    expectedDeletions: [table, note].map(({ id }) => ({ objectId: id, revision: deletion.find(({ op }) => op.objectId === id).revision })) },
  'op-batch-restore-removed-with-text-formats');

  await author.refused(await removal(null), 'rich_copy_recovery_unavailable');
  for (let turn = 0; turn < 2; turn += 1) {
    const deletion = await author.publish(await removal());
    assert.deepEqual(await f.objects(), []);
    assert.equal(f.rows('SELECT 1 FROM board_table_copy_recovery').length, 1);
    await author.refused(restore(deletion, [{ objectId: table.id, fields, rowLayout }]), 'rich_text_changed');
    const undo = restore(deletion);
    const [returned] = await author.publish(undo);
    assert.deepEqual([returned.tableFields.fields, returned.tableRowLayout, returned.tableTextFormat], [fields, rowLayout, cells]);
    assert.deepEqual((await peer.received(undo)).tableTextFormat, cells);
    assert.deepEqual(await f.stored(table.id), described());
    assert.deepEqual(f.rows('SELECT created_revision FROM board_rich_table_cells').map(row => row.created_revision), [returned.revision],
      'Aucune mise en forme ne reste sous une création disparue.');
    assert.equal(f.rows('SELECT 1 FROM board_table_copy_recovery').length, 0);
  }
});

test('une page ancienne retire et rend encore une zone dont le tableau a des colonnes typées', async t => {
  const f = await fixture(t);
  const [author, old] = await Promise.all([f.connect(f.owner), f.connect(f.owner, ['richText', 'richTextLists', 'richTextLinks', 'richCopy'])]);
  const zone = { id: 'zone', type: 'frame', x: 80, y: 80, w: 460, h: 260, text: 'Zone' };
  const typed = { ...table, frameParentId: zone.id };
  const formatted = { ...table, id: 'mis-en-forme', x: 900 };
  const [, { revision }] = await author.publish(create(author.scope, [zone, typed], [{ objectId: table.id, fields, rowLayout }]));
  const deletion = await old.publish(remove(old.scope, revision, [typed, zone], undefined, { requireRecovery: true }));
  assert.deepEqual(await f.objects(), []);
  await old.publish(create(old.scope, [zone, typed], undefined, { expectedDeletions: [zone, typed]
    .map(({ id }) => ({ objectId: id, revision: deletion.find(({ op }) => op.objectId === id).revision })) }));
  assert.deepEqual(await f.stored(table.id), { objectId: table.id, fields, rowLayout }, 'Le serveur rend lui-même les colonnes.');

  const [created] = await author.publish(create(author.scope, [formatted], [described(formatted.id)]));
  await old.refused(remove(old.scope, created.revision, [formatted], undefined, { requireRecovery: true }), 'rich_text_changed');
  assert.deepEqual(await f.stored(formatted.id), described(formatted.id), 'Des cellules mises en forme ne partent pas sans être décrites.');
});

test('sans l’outil Tableau, on double encore un tableau avec un post-it, sans pouvoir en poser un autre', async t => {
  const f = await fixture(t);
  const [author, participant] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  await author.publish(create(author.scope, [table, note], [described()]));
  const setting = await f.call(f.owner, `${f.path}/workshop/tools?participantTools=1`, 'PATCH',
    { expectedVersion: 0, draftScope: author.scope, active: true, hidden: ['tables'] });
  assert.equal(setting.status, 200, setting.data.code);
  const copies = [{ ...table, id: 'copie', y: 500 }, { ...note, id: 'double', y: 500 }];
  const fresh = create(participant.scope, copies, [described('copie')]);
  await participant.refused(fresh, 'workshop_tool_restricted');
  const operations = [table, note].map(({ id }, index) => ({ id: copyOperationId(id, randomUUID()), kind: 'create', object: copies[index] }));
  await participant.publish({ ...fresh, id: operations[0].id, operations });
  assert.deepEqual(await f.stored('copie'), described('copie'));
});

test('l’historique rend un tableau avec ses colonnes et ses cellules, puis tout s’efface après le délai', async t => {
  const f = await fixture(t);
  const [author, peer] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const created = await author.publish(create(author.scope, [table], [described()]));
  const undone = await author.publish(remove(author.scope, created[0].revision, [table], [described()]));
  const recover = revision => f.call(f.owner, `${f.path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope: author.scope });
  const recovered = await recover(undone[0].revision);
  assert.equal(recovered.status, 200, recovered.data.message);
  const seen = await peer.client.next(message => message.type === 'op' && message.op.id === recovered.data.op.id);
  assert.deepEqual([seen.tableFields.fields, seen.tableRowLayout, seen.tableTextFormat], [fields, rowLayout, cells]);
  assert.deepEqual(await f.stored(table.id), described());

  const last = await author.publish(remove(author.scope, seen.revision, [table], [described()]));
  f.advance(deletedObjectRecoveryWindowMs + 1);
  assert.equal((await recover(last[0].revision)).data.code, 'object_restore_unavailable');
  await f.prune();
  assert.equal(f.rows('SELECT 1 FROM board_rich_table_cells').length, 0);
  assert.equal(f.rows('SELECT 1 FROM board_table_fields').length, 0);
});

test('une création ordinaire ne prend pas la place d’un tableau mis en forme qui peut encore revenir', async t => {
  const f = await fixture(t);
  const [author, peer] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const [{ revision }] = await author.publish(create(author.scope, [table], [described()]));
  const gone = await author.publish(remove(author.scope, revision, [table], [described()], { requireRecovery: true }, 'op-batch-remove-with-text-formats'));
  const op = { id: randomUUID(), kind: 'create', object: table };
  peer.client.send({ type: 'op', draftScope: peer.scope, op });
  assert.equal((await peer.client.next(message => message.opId === op.id)).code, 'object_replaced', 'Un refus définitif : la page ne recommence pas.');
  await author.publish(create(author.scope, [table], [described()], { expectedDeletions: [{ objectId: table.id, revision: gone[0].revision }] },
    'op-batch-restore-removed-with-text-formats'));
  assert.deepEqual(await f.stored(table.id), described());
});

test('un contenu reposé depuis la bibliothèque remplace son tableau mis en forme, retiré entre-temps', async t => {
  const f = await fixture(t);
  const [author, peer] = await Promise.all([f.connect(f.owner), f.connect(f.editor)]);
  const scene = { objects: [table], ...portableTableFields([{ objectId: table.id, fields, rowLayout }]), tableTextFormats: [{ objectId: table.id, format: cells }] };
  const place = () => f.call(f.owner, f.path + '/scene-placements', 'POST', { action: 'place', id: randomUUID(), draftScope: author.scope, scene });
  const first = await place();
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.deepEqual(await f.stored(table.id), described());
  await peer.publish(remove(peer.scope, first.data.receipt.revision, [table], [described()], { requireRecovery: true }, 'op-batch-remove-with-text-formats'));
  assert.equal(f.rows('SELECT 1 FROM board_rich_table_cells').length, 1, 'gardées le temps d’un retour');
  const again = await place();
  assert.equal(again.status, 201, JSON.stringify(again.data));
  assert.deepEqual(await f.stored(table.id), described());
  assert.equal(f.rows('SELECT 1 FROM board_rich_table_cells').length, 1, 'les anciennes ne restent pas derrière');
});

test('annuler longtemps après rend encore ses colonnes à un tableau dont le texte n’a pas changé', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const typed = { objectId: table.id, fields, rowLayout };
  const send = async (kind, detail) => {
    const op = { id: randomUUID(), kind, ...detail };
    author.client.send({ type: 'op', draftScope: author.scope, op });
    const answer = await author.client.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(answer.code, undefined, answer.message);
    return answer;
  };
  await author.publish(create(author.scope, [table], [typed]));
  await send('delete', { objectId: table.id });
  f.advance(deletedObjectRecoveryWindowMs + 1);
  // La sauvegarde de l’objet n’existe plus : ses colonnes sont encore là, tenues par sa création et par l’empreinte de son texte.
  const returned = await send('create', { object: { ...table, x: 500 } });
  assert.deepEqual([returned.tableFields.fields, returned.tableRowLayout], [fields, rowLayout]);
  assert.deepEqual(await f.stored(table.id), typed);

  await send('delete', { objectId: table.id });
  await send('create', { object: { ...table, text: serializeTableText([['Autre', 'texte'], ['a', 'b']]) } });
  assert.deepEqual(await f.stored(table.id), { objectId: table.id, fields: null }, 'Un autre texte ne reprend aucune colonne.');
});

test('annuler puis rétablir la copie d’une zone de plus de 100 objets avec une grille et un tableau', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const zone = { id: 'zone', type: 'frame', x: 0, y: 0, w: 4000, h: 1200, text: 'Zone' };
  const frame = { id: 'grille', type: 'frame', x: 100, y: 700, w: 300, h: 160, text: 'Grille' };
  const member = { ...note, id: 'member', frameParentId: frame.id };
  const { w, h, placements: [place] } = layoutGridArea(frame, [member]);
  const loose = Array.from({ length: 105 }, (_, index) => ({ ...note, id: `libre-${index}`, x: 40 + index % 25 * 140, y: 40 + Math.floor(index / 25) * 120,
    frameParentId: zone.id }));
  const typed = { ...table, y: 850, x: 900, frameParentId: zone.id };
  const scene = [zone, ...loose, typed, { ...frame, w, h }, { ...member, ...place }];
  const gridAreas = [{ objectId: frame.id, noteIds: [member.id] }];
  const copy = rest => create(author.scope, scene, [described()], { gridAreas, ...rest }, 'op-batch-create-grid-areas');
  // Un objet que quelqu’un vient de supprimer reste récupérable, même si cette copie s’annule.
  const colleague = await f.connect(f.editor);
  const old = { ...note, id: 'ancien' };
  const removal = { id: randomUUID(), kind: 'delete', objectId: old.id };
  for (const op of [{ id: randomUUID(), kind: 'create', object: old }, removal]) {
    colleague.client.send({ type: 'op', draftScope: colleague.scope, op });
    await colleague.client.next(message => message.type === 'op' && message.op.id === op.id);
  }
  const created = await author.publish(copy());
  const undo = remove(author.scope, created.at(-1).revision, scene.toReversed(), [described()], { gridAreas }, 'op-batch-delete-grid-areas');
  undo.operations = undo.operations.map(operation => ({ ...operation,
    expectedCreatedRevision: created.find(({ op }) => op.object.id === operation.objectId).revision }));
  const undone = await author.publish(undo);
  assert.deepEqual(await f.objects(), []);
  const { data: { history } } = await f.call(f.editor, f.path + '/history?kind=deleted');
  assert.deepEqual(history.map(({ objectId, restorable }) => [objectId, restorable]), [[old.id, true]]);
  await author.publish(copy({ expectedDeletions: scene.map(({ id }) => ({ objectId: id, revision: undone.find(({ op }) => op.objectId === id).revision })) }));
  const back = await f.objects();
  assert.equal(back.length, scene.length);
  assert.deepEqual(back.find(({ id }) => id === frame.id).gridArea, { version: 1, noteIds: [member.id] });
  assert.deepEqual(await f.stored(table.id), described());
});

test('une grille et un tableau se copient, se coupent et reviennent ensemble', async t => {
  const f = await fixture(t);
  const author = await f.connect(f.owner);
  const member = { ...note, frameParentId: 'grille' };
  const frame = { id: 'grille', type: 'frame', x: 580, y: 80, w: 300, h: 160, text: 'Zone' };
  const { w, h, placements: [place] } = layoutGridArea(frame, [member]);
  const scene = [{ ...frame, w, h }, { ...member, ...place }, table];
  const gridAreas = [{ objectId: frame.id, noteIds: [note.id] }];
  const gridCopy = expectedDeletions => create(author.scope, scene, [described()],
    { gridAreas, ...(expectedDeletions && { expectedDeletions }) }, 'op-batch-create-grid-areas');
  const deletions = answer => scene.map(({ id }) => ({ objectId: id, revision: answer.find(({ op }) => op.objectId === id).revision }));

  const created = await author.publish(gridCopy());
  const copyUndo = remove(author.scope, created.at(-1).revision, scene.toReversed(), [described()], { gridAreas }, 'op-batch-delete-grid-areas');
  copyUndo.operations = copyUndo.operations.map(operation => ({ ...operation,
    expectedCreatedRevision: created.find(({ op }) => op.object.id === operation.objectId).revision }));
  const undone = await author.publish(copyUndo);
  assert.deepEqual(await f.objects(), []);
  const redone = await author.publish(gridCopy(deletions(undone)));
  assert.deepEqual(redone.find(({ op }) => op.object.id === table.id).tableTextFormat, cells);
  assert.deepEqual(await f.stored(table.id), described());

  const cut = tables => remove(author.scope, redone.at(-1).revision, scene.toReversed(), tables, { gridAreas }, 'op-batch-cut-grid-areas');
  await author.refused(cut(null), 'grid_cut_nonportable_object');
  const gone = await author.publish(cut([described()]));
  assert.deepEqual(await f.objects(), []);
  await author.refused(create(author.scope, scene, undefined, { gridAreas, expectedDeletions: deletions(gone) }, 'op-batch-create-grid-areas'), 'rich_text_changed');
  await author.publish(gridCopy(deletions(gone)));
  assert.deepEqual(await f.stored(table.id), described());
  assert.equal((await f.objects()).length, 3);
});
