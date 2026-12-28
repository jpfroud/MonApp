// Un objet supprimé puis remis (Ctrl+Z, journal) retrouve ce qui lui était lié ; un autre objet du même identifiant n’hérite de rien.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const halfHour = 30 * 60 * 1000;
const pathOf = id => `/api/boards/${id}`;
const outline = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Titles': '1' };
const item = (type, text, fields) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });

async function fixture(t) {
  const database = await temporaryDatabase();
  let time = Date.now();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false, deletedObjectOptions: { now: () => time } };
  const app = await startServer(database.path, options);
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, guest] = await Promise.all(['Anne', 'Bruno'].map(name => account(app.url, name)));
  async function call(actor, path, method = 'GET', body, expected = 200, headers = {}) {
    const { status, data } = await request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers } });
    assert.equal(status, expected, `${method} ${path} ${data?.code ?? ''} ${data?.message ?? ''}`);
    return data;
  }
  const board = async (objects, extra) => (await call(owner, '/api/boards/import', 'POST', { name: 'Retour entier', objects, ...extra }, 201)).board.id;
  async function open(id, actor = owner) {
    const socket = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ['textBackgrounds', '1']]);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    const send = async (type, op) => {
      const answer = socket.next(message => message.op?.id === op.id || message.opId === op.id);
      socket.send({ type, draftScope: snapshot.draftScope, op });
      const result = await answer;
      assert.equal(result.type, 'op', result.code);
      return result;
    };
    return { socket, snapshot, send, write: operation => send('op', { id: randomUUID(), ...operation }) };
  }
  /** Le journal remet l’objet ; Ctrl+Z le recrée. */
  const returns = {
    'Ctrl+Z': (client, id, object) => client.write({ kind: 'create', object }),
    journal: (client, id, object, deletion) => call(owner, `${pathOf(id)}/history/${deletion}`, 'POST', { operationId: randomUUID(), draftScope: client.snapshot.draftScope }),
  };
  function inspect(read) {
    const sql = new DatabaseSync(database.path);
    try { return read(sql); } finally { sql.close(); }
  }
  return { owner, guest, call, board, open, returns, inspect, advance(ms) { time += ms; } };
}

const scene = async (f, id) => (await f.call(f.owner, pathOf(id))).objects;
const removed = async (client, id) => (await client.write({ kind: 'delete', objectId: id })).revision;

for (const way of ['Ctrl+Z', 'journal']) {
  test(`${way} : le fond d’un texte revient, et la page l’apprend`, async t => {
    const f = await fixture(t);
    const text = item('text', 'Titre surligné');
    const id = await f.board([text]);
    const client = await f.open(id);
    await client.send('op-text-background', { id: randomUUID(), kind: 'update', objectId: text.id, patch: {},
      expectedTextBackground: { observedRevision: client.snapshot.revision, expectedColor: null, color: '#bde9e1' } });
    const deletion = await removed(client, text.id);
    const back = await f.returns[way](client, id, text, deletion);
    assert.equal((way === 'journal' ? await client.socket.next(message => message.op?.kind === 'create') : back).textBackground, '#bde9e1');
    assert.deepEqual((await f.open(id)).snapshot.textBackgrounds, [{ objectId: text.id, color: '#bde9e1' }]);
  });

  test(`${way} : la vue partagée d’un tableau revient`, async t => {
    const f = await fixture(t);
    const fields = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
    const table = item('table', serializeTableText([['Projet', 'Période'], ['Alpha', '2026-03-19']]), { w: 360, h: 220 });
    const id = await f.board([table], { tableFields: [{ objectId: table.id, fields }] });
    const client = await f.open(id);
    const { generation } = await f.call(f.owner, `${pathOf(id)}/table-fields/${table.id}`);
    const view = { version: 1, name: 'Par date', basis: 'fields', settings: { query: '', filterColumn: null, filterMode: 'all', rules: [],
      order: fields.map(field => field.id), hidden: [], sortColumn: fields[1].id, sortDirection: 'asc', groupColumn: null } };
    await f.call(f.owner, `${pathOf(id)}/table-shared-view/${table.id}?generation=${generation}`, 'PUT',
      { draftScope: client.snapshot.draftScope, expectedTag: null, view });
    const deletion = await removed(client, table.id);
    await f.returns[way](client, id, table, deletion);
    const now = await f.call(f.owner, `${pathOf(id)}/table-fields/${table.id}`);
    assert.notEqual(now.generation, generation);
    assert.deepEqual((await f.call(f.owner, `${pathOf(id)}/table-shared-view/${table.id}?generation=${now.generation}`)).view, view);
  });

  test(`${way} : l’étape du plan revient à sa place, avec son titre et sa consigne`, async t => {
    const f = await fixture(t);
    const notes = ['Un', 'Deux', 'Trois'].map((text, index) => item('sticky', text, { x: index * 240 }));
    const id = await f.board(notes);
    const client = await f.open(id);
    const plan = `${pathOf(id)}/presentation-outline`;
    const read = async () => (await f.call(f.owner, plan, 'GET', undefined, 200, outline)).outline;
    const patch = async body => { const { version } = await read(); return f.call(f.owner, plan, 'PATCH', { ...body, observedRevision: client.snapshot.revision, expectedVersion: version, draftScope: client.snapshot.draftScope }, 200, outline); };
    for (const { id: objectId } of notes) await patch({ action: 'add', objectId, kind: 'sticky' });
    const { generation } = (await read()).steps[1];
    await patch({ action: 'rename', objectId: notes[1].id, generation, expectedTitleVersion: null, text: 'Titre à garder' });
    await f.call(f.owner, `${plan}/instructions`, 'PATCH', { objectId: notes[1].id, generation, text: 'Consigne à garder', expectedVersion: null,
      expectedOutlineVersion: (await read()).version, observedRevision: client.snapshot.revision, draftScope: client.snapshot.draftScope }, 200, outline);
    const deletion = await removed(client, notes[1].id);
    assert.deepEqual((await read()).steps.map(step => step.id), [notes[0].id, notes[2].id]);
    // Le plan change pendant l’absence : l’étape garde son rang.
    await patch({ action: 'move', objectId: notes[2].id, anchorId: notes[0].id, side: 'before' });
    await f.returns[way](client, id, notes[1], deletion);
    const { steps } = await read();
    assert.deepEqual(steps.map(step => step.id), [notes[2], notes[0], notes[1]].map(note => note.id));
    const step = steps.find(step => step.id === notes[1].id);
    assert.equal(step.title, 'Titre à garder');
    const query = new URLSearchParams({ objectId: step.id, generation: step.generation });
    assert.equal((await f.call(f.owner, `${plan}/instructions?${query}`, 'GET', undefined, 200, outline)).instruction.text, 'Consigne à garder');
  });

  test(`${way} : chacun retrouve sa note de présentation, et elle seule`, async t => {
    const f = await fixture(t);
    const frame = item('frame', 'Zone présentée', { w: 400, h: 300 });
    const id = await f.board([frame]);
    await f.call(f.owner, `${pathOf(id)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
    const client = await f.open(id);
    const notePath = `${pathOf(id)}/presenter-notes/${frame.id}`;
    const read = async actor => (await f.call(actor, notePath)).note;
    for (const actor of [f.owner, f.guest]) {
      const { frameRevision } = await read(actor);
      await f.call(actor, notePath, 'PUT', { text: `Note de ${actor.id}`, expectedVersion: null, frameRevision });
    }
    const deletion = await removed(client, frame.id);
    await f.returns[way](client, id, frame, deletion);
    for (const actor of [f.owner, f.guest]) assert.equal((await read(actor)).text, `Note de ${actor.id}`);
  });

  test(`${way} : une copie liée suit encore son original, que l’un ou l’autre ait été supprimé`, async t => {
    const f = await fixture(t);
    const note = item('sticky', 'Original');
    const [source, target] = [await f.board([note]), await f.board([])];
    const [from, to] = [await f.open(source), await f.open(target)];
    const { copyId } = await f.call(f.owner, `${pathOf(target)}/synced-copies`, 'POST',
      { id: randomUUID(), sourceBoardId: source, sourceObjectId: note.id, draftScope: to.snapshot.draftScope, x: 0, y: 0 }, 201);
    const content = async actor => (await f.call(actor, `${pathOf(target)}/synced-copies`)).copies[0]?.content?.text;
    assert.equal(await content(f.owner), 'Original');
    await f.returns[way](from, source, note, await removed(from, note.id));
    assert.equal(await content(f.owner), 'Original', 'original remis');
    await from.write({ kind: 'update', objectId: note.id, patch: { text: 'Original récrit' } });
    assert.equal(await content(f.owner), 'Original récrit');
    const [copy] = await scene(f, target);
    await f.returns[way](to, target, copy, await removed(to, copyId));
    assert.equal(await content(f.owner), 'Original récrit', 'copie remise');
    // Les droits se relisent à chaque lecture : la copie remise n’ouvre rien à qui ne lit pas l’original.
    await f.call(f.owner, `${pathOf(target)}/share`, 'POST', { email: f.guest.email, role: 'viewer' });
    assert.equal(await content(f.guest), undefined);
  });
}

/** Une zone au plan, titrée, avec une consigne et la note de deux personnes. */
async function staged(t) {
  const f = await fixture(t);
  const frame = item('frame', 'Zone présentée', { w: 400, h: 300 });
  const id = await f.board([frame]);
  await f.call(f.owner, `${pathOf(id)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
  const client = await f.open(id);
  const plan = `${pathOf(id)}/presentation-outline`;
  const read = async () => (await f.call(f.owner, plan, 'GET', undefined, 200, outline)).outline;
  const base = { observedRevision: client.snapshot.revision, draftScope: client.snapshot.draftScope };
  await f.call(f.owner, plan, 'PATCH', { ...base, action: 'add', objectId: frame.id, kind: 'frame', expectedVersion: (await read()).version }, 200, outline);
  const { version, steps: [{ generation }] } = await read();
  await f.call(f.owner, `${plan}/instructions`, 'PATCH', { ...base, objectId: frame.id, generation, text: 'Consigne gardée', expectedVersion: null, expectedOutlineVersion: version }, 200, outline);
  const notePath = `${pathOf(id)}/presenter-notes/${frame.id}`;
  for (const actor of [f.owner, f.guest]) {
    const { note: { frameRevision } } = await f.call(actor, notePath);
    await f.call(actor, notePath, 'PUT', { text: `Note de ${actor.name ?? actor.id}`, expectedVersion: null, frameRevision });
  }
  const kept = () => f.inspect(sql => ({
    consignes: sql.prepare('SELECT count(*) AS n FROM board_outline_instructions WHERE board_id = ?').get(id).n,
    notes: sql.prepare('SELECT (SELECT count(*) FROM board_presenter_notes WHERE board_id = ?) + (SELECT count(*) FROM board_presenter_note_cuts WHERE board_id = ?) AS n').get(id, id).n,
  }));
  return { ...f, frame, id, client, plan, read, notePath, kept };
}

test('un autre contenu sous le même identifiant ne retrouve rien, ni ce que la copie de secours expirée gardait', async t => {
  const f = await staged(t);
  const deletion = await removed(f.client, f.frame.id);
  assert.deepEqual(f.kept(), { consignes: 1, notes: 2 });
  await f.client.write({ kind: 'create', object: { ...f.frame, text: 'Une autre zone' } });
  assert.deepEqual((await f.read()).steps, []);
  assert.equal((await f.call(f.owner, f.notePath)).note.text, null);
  assert.equal(f.kept().consignes, 0);
  await f.call(f.owner, `${pathOf(f.id)}/history/${deletion}`, 'POST', { operationId: randomUUID(), draftScope: f.client.snapshot.draftScope }, 404);

  const late = await staged(t);
  await removed(late.client, late.frame.id);
  late.advance(halfHour + 1);
  await late.client.write({ kind: 'create', object: late.frame });
  assert.deepEqual((await late.read()).steps, []);
  assert.equal((await late.call(late.owner, late.notePath)).note.text, null);
});

test('l’expiration, l’archivage et la perte de l’accès emportent ce qui attendait l’objet', async t => {
  const expired = await staged(t);
  await removed(expired.client, expired.frame.id);
  expired.advance(halfHour + 1);
  for (let tries = 0; tries < 60 && expired.kept().consignes + expired.kept().notes; tries++) await new Promise(done => setTimeout(done, 250));
  assert.deepEqual(expired.kept(), { consignes: 0, notes: 0 });

  const archived = await staged(t);
  await removed(archived.client, archived.frame.id);
  await archived.call(archived.owner, pathOf(archived.id), 'DELETE');
  assert.deepEqual(archived.kept(), { consignes: 0, notes: 0 });

  const revoked = await staged(t);
  await removed(revoked.client, revoked.frame.id);
  await revoked.call(revoked.owner, `${pathOf(revoked.id)}/share?email=${encodeURIComponent(revoked.guest.email)}`, 'DELETE');
  await revoked.client.write({ kind: 'create', object: revoked.frame });
  await revoked.call(revoked.owner, `${pathOf(revoked.id)}/share`, 'POST', { email: revoked.guest.email, role: 'editor' });
  assert.equal((await revoked.call(revoked.guest, revoked.notePath)).note.text, null);
  assert.notEqual((await revoked.call(revoked.owner, revoked.notePath)).note.text, null);
});

test('remises d’un seul coup, trois étapes retrouvent leur rang, leur consigne et leur masque', async t => {
  const f = await fixture(t);
  const zones = ['Une', 'Deux', 'Trois'].map((text, index) => item('frame', text, { x: index * 500, w: 400, h: 300 }));
  const id = await f.board([]);
  await f.call(f.owner, `${pathOf(id)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
  const client = await f.open(id);
  const plan = `${pathOf(id)}/presentation-outline`;
  const { draftScope } = client.snapshot;
  let observedRevision;
  for (const object of zones) ({ revision: observedRevision } = await client.write({ kind: 'create', object }));
  const read = async () => (await f.call(f.owner, plan, 'GET', undefined, 200, outline)).outline;
  const patch = async (path, body) => f.call(f.owner, plan + path, 'PATCH', { ...body, draftScope }, 200, outline);
  for (const { id: objectId } of zones) await patch('', { action: 'add', objectId, kind: 'frame', observedRevision, expectedVersion: (await read()).version });
  for (const { id: objectId, generation } of (await read()).steps) {
    await patch('/instructions', { objectId, generation, text: `Consigne ${objectId}`, observedRevision, expectedVersion: null, expectedOutlineVersion: (await read()).version });
  }
  const batch = async (to, operations) => {
    const id = operations[0].id;
    const answer = to.socket.next(message => message.type === 'ops' && message.operations[0].op.id === id || message.op?.id === id || message.id === id && message.type === 'batch-error');
    to.socket.send({ type: `op-batch-${operations[0].kind}`, id, draftScope: to.snapshot.draftScope, operations });
    const { type, code, message } = await answer;
    assert.notEqual(type, 'batch-error', `${code} ${message}`);
  };
  const generations = () => new Map(f.inspect(sql => sql.prepare('SELECT id, created_revision AS made FROM board_objects WHERE board_id = ? AND deleted = 0').all(id)).map(({ id, made }) => [id, made]));
  const remove = () => { const made = generations(); return batch(client, zones.map(({ id: objectId }) => ({ id: randomUUID(), kind: 'delete', objectId, expectedCreatedRevision: made.get(objectId) }))); };
  const put = to => batch(to, zones.map(object => ({ id: randomUUID(), kind: 'create', object })));
  const kept = () => f.inspect(sql => sql.prepare('SELECT object_id, generation, text FROM board_outline_instructions WHERE board_id = ?').all(id));

  await patch('/covers', { action: 'hide', objectId: zones[1].id, generation: (await read()).steps[1].generation });
  await remove();
  await put(client);
  const { steps } = await read();
  const stored = f.inspect(sql => JSON.parse(sql.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?').get(id).steps));
  assert.deepEqual(steps.map(({ id }) => id), zones.map(({ id }) => id));
  assert.deepEqual(stored.map(({ id, hidden }) => [id, Boolean(hidden)]), zones.map(({ id }, index) => [id, index === 1]));
  for (const { id: objectId, generation } of steps) assert.deepEqual(kept().filter(row => row.object_id === objectId).map(({ generation, text }) => [generation, text]), [[generation, `Consigne ${objectId}`]]);

  // Remises d’un coup par un éditeur qui n’anime pas, elles ne rentrent pas au plan.
  await patch('/covers', { action: 'reveal', objectId: zones[1].id, generation: steps[1].generation });
  await remove();
  await put(await f.open(id, f.guest));
  assert.equal((await scene(f, id)).length, 3);
  assert.deepEqual((await read()).steps, []);
});

test('l’archivage laisse sa consigne à un objet présent qu’une coupe ancienne attendait encore', async t => {
  const f = await staged(t);
  f.inspect(sql => sql.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1)')
    .run(f.id, `:cut:${f.frame.id}`, JSON.stringify({ generation: 1, deletion: 2, until: Date.now() + halfHour })));
  await f.call(f.owner, pathOf(f.id), 'DELETE');
  assert.equal(f.kept().consignes, 1);
});

test('rien de ce qui attend un objet supprimé ne sort par une version, une archive ou une copie du tableau', async t => {
  const f = await staged(t);
  await removed(f.client, f.frame.id);
  const { version } = await f.call(f.owner, `${pathOf(f.id)}/versions`, 'POST', { name: 'Pendant l’absence' }, 201);
  const { board: copy } = await f.call(f.owner, `${pathOf(f.id)}/duplicate`, 'POST', undefined, 201);
  const outputs = [await f.call(f.owner, `${pathOf(f.id)}/versions/${version.id}`), await f.call(f.owner, `${pathOf(f.id)}/native-archive`),
    await f.call(f.owner, pathOf(f.id)), await f.call(f.owner, f.plan, 'GET', undefined, 200, outline), (await f.open(f.id)).snapshot,
    await f.call(f.owner, pathOf(copy.id)), await f.call(f.owner, `${pathOf(copy.id)}/presentation-outline`, 'GET', undefined, 200, outline)];
  assert.doesNotMatch(JSON.stringify(outputs), /Consigne gardée|Note de/u);
});

test('deux personnes qui remettent le même objet : une seule le recrée, tout se rattache une fois', async t => {
  const f = await staged(t);
  const other = await f.open(f.id, f.guest);
  await removed(f.client, f.frame.id);
  const results = await Promise.allSettled([f.client, other].map(client => client.write({ kind: 'create', object: f.frame })));
  assert.deepEqual(results.map(({ status }) => status).toSorted(), ['fulfilled', 'rejected']);
  assert.equal((await f.read()).steps.length, 1);
  assert.deepEqual(f.kept(), { consignes: 1, notes: 2 });
});

test('un droit retiré sur l’original pendant la suppression ne se rouvre pas au retour de la copie liée', async t => {
  const f = await fixture(t);
  const note = item('sticky', 'Contenu réservé');
  const [source, target] = [await f.board([note]), await f.board([])];
  for (const id of [source, target]) await f.call(f.owner, `${pathOf(id)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
  const to = await f.open(target);
  const { copyId } = await f.call(f.owner, `${pathOf(target)}/synced-copies`, 'POST',
    { id: randomUUID(), sourceBoardId: source, sourceObjectId: note.id, draftScope: to.snapshot.draftScope, x: 0, y: 0 }, 201);
  const [copy] = await scene(f, target);
  // L’invité supprime la copie, perd l’original de vue, puis défait sa propre suppression : le lien revient, sans rien lui montrer.
  const guest = await f.open(target, f.guest);
  await removed(guest, copyId);
  await f.call(f.owner, `${pathOf(source)}/share?email=${encodeURIComponent(f.guest.email)}`, 'DELETE');
  await guest.write({ kind: 'create', object: copy });
  assert.deepEqual((await f.call(f.guest, `${pathOf(target)}/synced-copies`)).copies, [{ id: copyId }]);
  assert.equal((await f.call(f.owner, `${pathOf(target)}/synced-copies`)).copies[0].content.text, 'Contenu réservé');
  await f.call(f.owner, `${pathOf(source)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
  await removed(to, copyId);
  await f.call(f.owner, `${pathOf(source)}/share?email=${encodeURIComponent(f.guest.email)}`, 'DELETE');
  await to.write({ kind: 'create', object: copy });
  assert.deepEqual((await f.call(f.guest, `${pathOf(target)}/synced-copies`)).copies, [{ id: copyId }]);
  assert.equal((await f.call(f.owner, `${pathOf(target)}/synced-copies`)).copies[0].content.text, 'Contenu réservé');
});

test('des originaux et des copies remis au même moment dans deux tableaux liés l’un à l’autre : aucun blocage', async t => {
  const f = await fixture(t);
  const notes = [item('sticky', 'Dans A'), item('sticky', 'Dans B')];
  const boards = await Promise.all(notes.map(note => f.board([note])));
  const clients = await Promise.all(boards.map(id => f.open(id)));
  const copies = await Promise.all([0, 1].map(async index => (await f.call(f.owner, `${pathOf(boards[index])}/synced-copies`, 'POST',
    { id: randomUUID(), sourceBoardId: boards[1 - index], sourceObjectId: notes[1 - index].id, draftScope: clients[index].snapshot.draftScope, x: 400, y: 0 }, 201)).copyId));
  for (let round = 0; round < 8; round++) {
    const before = await Promise.all(boards.map(id => scene(f, id)));
    // Chaque tableau supprime puis remet son original et sa copie de l’autre, pendant que l’autre fait de même.
    await Promise.all([0, 1].map(async index => {
      for (const object of before[index]) await removed(clients[index], object.id);
      for (const object of before[index]) await clients[index].write({ kind: 'create', object });
    }));
  }
  for (const index of [0, 1]) {
    const { copies: [copy] } = await f.call(f.owner, `${pathOf(boards[index])}/synced-copies`);
    assert.equal(copy.id, copies[index]);
    assert.equal(copy.content.text, notes[1 - index].text);
  }
});

test('l’étape, la vue et le lien défaits par une personne ne reviennent pas par une autre qui ne pourrait pas les refaire', async t => {
  for (const way of ['Ctrl+Z', 'journal']) {
    // L’animatrice retire la zone de son déroulé en la supprimant ; un éditeur qui n’anime pas la remet.
    const f = await staged(t);
    const deletion = await removed(f.client, f.frame.id);
    const guest = await f.open(f.id, f.guest);
    if (way === 'journal') await f.call(f.guest, `${pathOf(f.id)}/history/${deletion}`, 'POST', { operationId: randomUUID(), draftScope: guest.snapshot.draftScope });
    else await guest.write({ kind: 'create', object: f.frame });
    assert.deepEqual((await f.read()).steps, [], way);
    assert.notEqual((await f.call(f.owner, f.notePath)).note.text, null, 'les notes restent à leur auteur');
  }
  // Il défait en revanche sa propre suppression, étape comprise.
  const own = await staged(t);
  const guest = await own.open(own.id, own.guest);
  await removed(guest, own.frame.id);
  await guest.write({ kind: 'create', object: own.frame });
  assert.equal((await own.read()).steps.length, 1);
  // L’animatrice remet ce qu’un autre a supprimé.
  await removed(guest, own.frame.id);
  await own.client.write({ kind: 'create', object: own.frame });
  assert.equal((await own.read()).steps.length, 1);

  const f = await fixture(t);
  const note = item('sticky', 'Original à couper');
  const [source, target] = [await f.board([note]), await f.board([])];
  await f.call(f.owner, `${pathOf(target)}/share`, 'POST', { email: f.guest.email, role: 'editor' });
  const to = await f.open(target);
  await f.call(f.owner, `${pathOf(target)}/synced-copies`, 'POST',
    { id: randomUUID(), sourceBoardId: source, sourceObjectId: note.id, draftScope: to.snapshot.draftScope, x: 0, y: 0 }, 201);
  const [copy] = await scene(f, target);
  await removed(to, copy.id);
  await (await f.open(target, f.guest)).write({ kind: 'create', object: copy });
  assert.deepEqual((await f.call(f.owner, `${pathOf(target)}/synced-copies`)).copies, []);
});

test('un grand plan garde une étape absente sans ralentir ses écritures', async t => {
  const f = await fixture(t);
  const notes = [item('sticky', 'Une'), item('sticky', 'Deux')];
  const id = await f.board(notes);
  const client = await f.open(id);
  const plan = `${pathOf(id)}/presentation-outline`;
  const read = async () => (await f.call(f.owner, plan, 'GET', undefined, 200, outline)).outline;
  const base = { draftScope: client.snapshot.draftScope, observedRevision: client.snapshot.revision };
  for (const { id: objectId } of notes) await f.call(f.owner, plan, 'PATCH', { ...base, action: 'add', objectId, kind: 'sticky', expectedVersion: (await read()).version }, 200, outline);
  f.inspect(sql => {
    sql.exec('BEGIN IMMEDIATE');
    const insert = sql.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, ?)');
    const { steps } = sql.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?').get(id);
    const more = Array.from({ length: 6_000 }, (_, index) => ({ id: `grand-${index}`, generation: -1 - index }));
    for (const step of more) insert.run(id, step.id, JSON.stringify({ ...notes[0], id: step.id }), step.generation);
    sql.prepare('UPDATE board_presentation_outlines SET steps = ? WHERE board_id = ?').run(JSON.stringify([...JSON.parse(steps), ...more]), id);
    sql.exec('COMMIT');
  });
  await removed(client, notes[0].id);
  const { version } = await read();
  const start = performance.now();
  await f.call(f.owner, plan, 'PATCH', { ...base, action: 'remove', objectId: notes[1].id, expectedVersion: version }, 200, outline);
  assert.ok(performance.now() - start < 3_000, `${Math.round(performance.now() - start)} ms`);
  await client.write({ kind: 'create', object: notes[0] });
  assert.equal((await read()).steps[0].id, notes[0].id);
});
