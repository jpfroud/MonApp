/**
 * Les postes (server/board-desks.mjs) : un tableau n’en retient pas un autre, et ce qui se retire pendant qu’une écriture attend
 * — un droit, un compte, un lien, une session, le tour public — s’enregistre avant ou après elle, jamais au milieu.
 * `hold` retient un tableau depuis une autre session de PostgreSQL : le travail parti attend vraiment, dans la base.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { before, after, test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createBoardDesks, deskCount, deskOptions } from '../../../server/board-desks.mjs';
import { receivedError, sentError } from '../../../server/desk-work.mjs';
import { newPlanner } from '../../../server/planner.mjs';
import { phrase } from '../../../server/phrase.mjs';
import { createStore } from '../../../server/store.mjs';
import { RequestError } from '../../../server/validation.mjs';
import { account, connectBoard, designate, request, startServer } from '../../product/support.mjs';
import { create, sticky as visitorSticky, visitorServer } from '../../support/visitor-guests.mjs';
import { servedDatabase } from '../served.mjs';
import { query, relay, serviceBase, until } from './support.mjs';

const undo = [];
before(async () => {
  const model = await serviceBase({ after: work => undo.unshift(work) }, { contracts: ['workspace-administration'] });
  process.env.CANEVIF_TEST_SERVED = model.name;
});
after(async () => { for (const work of undo) await work(); });

const note = (text = 'Idée') => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text });
const nameOf = path => new URL(path).pathname.slice(1);

/** Retient les écritures de ce tableau pendant `ms`, à partir du retour ; `released` : la fin. */
async function holdBoard(base, id, ms) {
  const done = query(base, "SELECT pg_advisory_xact_lock(4, hashtext($1)), pg_sleep($2::float8 / 1000)", [id, ms]);
  await until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 4 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).length);
  return { released: done };
}
const waiting = base => until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted")).length);

/** Un serveur, une personne propriétaire, une autre qui édite, deux tableaux. */
async function workshop(t, { through } = {}) {
  const database = await servedDatabase();
  const link = through && await relay(t);
  const app = await startServer(link ? database.path.replace(/socket=[^&]+/u, `socket=${link.directory}`) : database.path);
  const lives = [];
  t.after(async () => { for (const live of lives) live.socket.terminate(); await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['Nour', 'Luc'].map(name => account(app.url, name)));
  const call = async (person, path, method = 'GET', body) => {
    const { status, data } = await request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
    assert.ok(status < 300, `${method} ${path} : ${status} ${data?.code}`);
    return data;
  };
  const board = async () => {
    const { board: { id } } = await call(owner, '/api/boards', 'POST', { name: 'Atelier' });
    await call(owner, `/api/boards/${id}/share`, 'POST', { email: editor.email, role: 'editor' });
    return id;
  };
  const base = nameOf(database.path);
  return {
    app, link, base, owner, editor, call, board,
    async join(person, id, query) {
      const live = connectBoard(app.url, id, person.cookie, query);
      lives.push(live);
      await live.open;
      const { draftScope } = await live.next(({ type }) => type === 'snapshot');
      return { ...live, scope: draftScope, write(op) { const full = { id: randomUUID(), ...op }; live.send({ type: 'op', draftScope, op: full }); return full.id; },
        answered: id => live.next(message => message.op?.id === id || message.opId === id || message.operationId === id || message.id === id, 10_000) };
    },
    hold: (id, ms) => holdBoard(base, id, ms),
    waits: () => waiting(base),
    recorded: async (person, id) => (await query(base, 'SELECT operation_id AS id FROM board_operations WHERE board_id = $1 AND user_id = $2 ORDER BY revision', [id, person.id])).map(row => row.id),
  };
}

test('un tableau retenu n’empêche ni d’écrire dans un autre, ni d’en lire la liste', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const [first, second] = [await f.board(), await f.board()];
  const [slow, quick] = [await f.join(f.editor, first), await f.join(f.editor, second)];
  let over = false;
  const { released } = await f.hold(first, 2500);
  void released.then(() => { over = true; });
  const late = slow.write({ kind: 'create', object: note() });
  await f.waits();
  for (let turn = 0; turn < 10; turn++) await quick.answered(quick.write({ kind: 'create', object: note() }));
  assert.equal((await request(f.app.url, '/api/boards', { cookie: f.editor.cookie })).data.boards.length, 2);
  assert.equal(over, false, 'dix écritures et une lecture ont abouti pendant que l’autre tableau attendait');
  await released;
  await slow.answered(late);
  assert.deepEqual(await f.recorded(f.editor, first), [late]);
});

/** Un planificateur déjà rempli, posé dans la base sans passer par la page. */
async function fillPlanner(f, id, perColumn) {
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const notes = columns.flatMap((column, rank) => Array.from({ length: perColumn }, (_, index) => ({ id: `p${rank}-${index}`, type: 'sticky', text: '', x: column.x + 5, y: column.y + 60 + index, w: 40, h: 40, frameParentId: column.id })));
  for (const column of columns) column.gridArea.noteIds = notes.filter(({ frameParentId }) => frameParentId === column.id).map(({ id }) => id);
  const objects = JSON.stringify([zone, ...columns, ...notes].map(object => ({ ...object, fill: '#bde9e1' }))).replaceAll("'", "''");
  await query(f.base, `BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO board_objects (board_id, id, payload, created_revision, deleted)
    SELECT '${id}', value ->> 'id', value::text, 0, 0 FROM json_array_elements('${objects}'); COMMIT`);
  return { zone, columns, notes, size: 1 + columns.length + notes.length };
}

test('supprimer, rétablir, grouper, déplacer un planificateur, commenter, voter, minuter : rien n’attend le tableau voisin', { timeout: 90_000 }, async t => {
  const f = await workshop(t);
  const [first, second] = [await f.board(), await f.board()];
  const planner = await fillPlanner(f, second, 3);
  const [slow, quick] = [await f.join(f.editor, first), await f.join(f.owner, second)];
  const written = [note('un'), note('deux')];
  for (const object of written) await quick.answered(quick.write({ kind: 'create', object }));
  let over = false;
  const { released } = await f.hold(first, 12_000);
  void released.then(() => { over = true; });
  const late = slow.write({ kind: 'create', object: note() });
  await f.waits();
  const steps = {
    async suppression() { await quick.answered(quick.write({ kind: 'delete', objectId: written[0].id })); },
    async retour() { await quick.answered(quick.write({ kind: 'create', object: written[0] })); },
    async lot() {
      const id = randomUUID();
      const operations = written.map(({ id: objectId }) => ({ id: randomUUID(), kind: 'update', objectId, patch: { x: 50 } }));
      quick.send({ type: 'op-batch', id, draftScope: quick.scope, operations });
      const answer = await quick.next(message => message.id === id || message.op?.id === operations[1].id, 10_000);
      assert.equal(answer.type, 'op', answer.code);
    },
    async planificateur() {
      const answer = await quick.answered(quick.write({ kind: 'update', objectId: planner.zone.id, patch: { x: 40 } })).catch(error => error);
      assert.notEqual(answer.type, 'error', answer.code);
    },
    async commentaire() {
      const { comment } = await f.call(f.owner, `/api/boards/${second}/comments`, 'POST', { text: 'À revoir', objectId: written[1].id });
      await quick.next(message => message.type === 'comment' && message.comment.id === comment.id);
      await f.call(f.owner, `/api/boards/${second}/comments/${comment.id}`, 'PATCH', { resolved: true });
    },
    async vote() {
      const id = randomUUID();
      await f.call(f.owner, `/api/boards/${second}/voting`, 'POST', { action: 'start', id, name: 'Priorités', votes: 2, closers: 'editors', kinds: ['sticky'], objectIds: null });
      const { active } = await f.call(f.owner, `/api/boards/${second}/voting`, 'POST', { action: 'vote', id, expectedVersion: 0, votes: [written[1].id] });
      assert.deepEqual(active.mine.votes, [written[1].id]);
    },
    async minuteur() {
      const { timer } = await f.call(f.owner, `/api/boards/${second}/workshop?timerPause=1`, 'POST', { action: 'timer-start', durationSeconds: 60 });
      assert.ok(timer.endsAt);
      await quick.next(message => message.type === 'workshop-timer');
    },
    async verrou() {
      const at = `/api/boards/${second}/object-lock/${written[1].id}`;
      const { generation } = await f.call(f.owner, at);
      await f.call(f.owner, at, 'PUT', { operationId: randomUUID(), draftScope: quick.scope, expectedGeneration: generation, expectedToken: null, mode: 'facilitator' });
      await quick.next(message => message.op?.objectId === written[1].id && message.op.patch?.locked === true);
      assert.equal((await f.call(f.owner, at)).mode, 'facilitator');
    },
    async plan() {
      const at = `/api/boards/${second}/presentation-outline`;
      const [{ outline: { version } }, { revision }] = [await f.call(f.owner, at), await f.call(f.owner, `/api/boards/${second}`)];
      const { outline } = await f.call(f.owner, at, 'PATCH', { action: 'add', objectId: written[1].id, expectedVersion: version, observedRevision: revision, draftScope: quick.scope });
      assert.deepEqual(outline.steps.map(({ id }) => id), [written[1].id]);
    },
    async regroupement() {
      const pair = ['#aabbcc', '#ffe39b'].map((color, index) => ({ ...note(`note ${index}`), x: 400 * index, color }));
      for (const object of pair) await quick.answered(quick.write({ kind: 'create', object }));
      const at = `/api/boards/${second}/note-color-clusters`;
      const input = { draftScope: quick.scope, requestId: randomUUID(), noteIds: pair.map(({ id }) => id), titles: null };
      const { preview } = await f.call(f.owner, `${at}/preview`, 'POST', input);
      await f.call(f.owner, at, 'POST', { ...input, previewToken: preview.token });
      const { objects } = await f.call(f.owner, `/api/boards/${second}`);
      assert.deepEqual(pair.map(({ id }) => objects.find(object => object.id === id).frameParentId).sort(), preview.groups.map(({ frame }) => frame.id).sort());
    },
  };
  for (const [name, step] of Object.entries(steps)) {
    await step().catch(cause => { throw new Error(`${name} : ${cause.message}`, { cause }); });
    assert.equal(over, false, `${name} a attendu le tableau voisin`);
  }
  await released;
  await slow.answered(late);
});

/** Ce qui se retire pendant qu’une écriture attend dans la base ; `gone` : la page doit ensuite être refusée ou fermée. */
const withdrawals = {
  'un droit retiré': (f, id) => f.call(f.owner, `/api/boards/${id}/share?member=${f.editor.id}`, 'DELETE'),
  'un rôle abaissé': (f, id) => f.call(f.owner, `/api/boards/${id}/share`, 'PATCH', { userId: f.editor.id, role: 'viewer', expectedRole: 'editor' }),
  'une session fermée': f => f.call(f.editor, '/api/auth/logout', 'POST'),
  'un compte suspendu': async (f, id, { organization }) => f.call(f.owner, `/api/organizations/${organization}/suspensions`, 'POST', { userIds: [f.editor.id] }),
};
for (const [name, withdraw] of Object.entries(withdrawals)) test(`${name} pendant une écriture : elle aboutit et se publie avant, rien ne s’enregistre après`, { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  let id, organization;
  if (name === 'un compte suspendu') {
    organization = (await f.call(f.owner, '/api/organizations', 'POST', { name: 'Espace' })).organization.id;
    const { token } = await f.call(f.owner, `/api/organizations/${organization}/invites`, 'POST', {});
    await f.call(f.editor, '/api/organization-invites/redeem', 'POST', { token });
    const { space } = await f.call(f.owner, `/api/organizations/${organization}/spaces`, 'POST', { name: 'Salon' });
    await f.call(f.owner, `/api/spaces/${space.id}/members/${f.editor.id}`, 'PUT', { role: 'editor', expectedRole: null });
    ({ board: { id } } = await f.call(f.owner, '/api/boards', 'POST', { name: 'Atelier', spaceId: space.id }));
  } else id = await f.board();
  const [watcher, writer] = [await f.join(f.owner, id), await f.join(f.editor, id)];
  const { released } = await f.hold(id, 700);
  const early = writer.write({ kind: 'create', object: note('avant') });
  await f.waits();
  const withdrawn = withdraw(f, id, { organization });
  const late = Array.from({ length: 5 }, () => writer.write({ kind: 'create', object: note('après') }));
  await Promise.all([released, withdrawn]);
  const after = Array.from({ length: 5 }, () => writer.write({ kind: 'create', object: note('trop tard') }));
  await watcher.answered(early);
  // Une écriture de la propriétaire ferme la marche : tout ce qui précède est réglé quand elle revient.
  await watcher.answered(watcher.write({ kind: 'create', object: note('fin') }));
  const recorded = await f.recorded(f.editor, id);
  assert.equal(recorded[0], early);
  assert.deepEqual(recorded.filter(one => after.includes(one)), []);
  assert.deepEqual(recorded, [early, ...late].slice(0, recorded.length), 'dans l’ordre envoyé, sans trou');
});

test('un tour privé qui commence pendant une écriture : elle se publie avant, la suivante ne montre plus rien aux autres', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  await designate(f.app.url, id, f.owner, f.editor);
  const [watcher, writer] = [await f.join(f.owner, id), await f.join(f.editor, id)];
  const seen = [];
  watcher.socket.on('message', raw => seen.push(raw.toString()));
  const { released } = await f.hold(id, 700);
  const early = writer.write({ kind: 'create', object: note('public') });
  await f.waits();
  const started = f.call(f.owner, `/api/boards/${id}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  await Promise.all([released, started]);
  writer.write({ kind: 'create', object: note('secret-du-tour') });
  await writer.answered(early);
  await watcher.answered(watcher.write({ kind: 'create', object: note('fin') })).catch(() => {});
  const at = marker => seen.findIndex(frame => frame.includes(marker));
  assert.ok(at(early) >= 0 && at(early) < at('private-workshop-changed'));
  const rows = await query(f.base, 'SELECT payload FROM board_objects WHERE board_id = $1', [id]);
  assert.equal(rows.some(({ payload }) => payload.includes('secret-du-tour')) && at('secret-du-tour') < 0, false, 'rien d’enregistré en public sans être montré');
  assert.equal(at('secret-du-tour') >= 0 && at('secret-du-tour') > at('private-workshop-changed'), false, 'rien de montré après le début du tour');
});

test('un lien visiteur fermé pendant une écriture du tableau : la visite suivante est refusée et n’écrit rien', { timeout: 60_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Nour');
  const id = await server.board(owner, 'Atelier', [visitorSticky(0, 0)]);
  const link = await server.link(owner, id, 'contribute');
  const guest = await server.guest(link);
  const early = Array.from({ length: 4 }, (_, index) => guest.edit([create(visitorSticky(300, index * 200))]));
  const closed = server.call(`/api/boards/${id}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' });
  const late = Array.from({ length: 4 }, (_, index) => guest.edit([create(visitorSticky(600, index * 200))]));
  const answers = await Promise.all([...early, ...late]);
  assert.ok((await closed).status < 300, `${(await closed).status}`);
  assert.notEqual((await guest.edit([create(visitorSticky(900, 0))])).status, 200);
  assert.equal((await server.scene(owner, id)).objects.length, 1 + answers.filter(({ status }) => status === 200).length);
});

test('une personne ne remplit pas la file d’un tableau : au-delà de 32 demandes, elle est arrêtée, et les autres écrivent', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const [editor, owner] = [await f.join(f.editor, id), await f.join(f.owner, id)];
  const { released } = await f.hold(id, 3_000);
  const first = editor.write({ kind: 'create', object: note() });
  await f.waits();
  const ask = person => request(f.app.url, `/api/boards/${id}/comments`, { cookie: person.cookie, method: 'POST', body: { text: 'Avis' }, headers: { 'X-Canevif-Account': person.id } });
  const asked = Array.from({ length: 40 }, () => ask(f.editor));
  const settled = ask(f.owner);
  const statuses = (await Promise.all(asked)).map(({ status }) => status);
  assert.deepEqual([201, 429].map(wanted => statuses.filter(status => status === wanted).length), [32, 8]);
  assert.equal((await settled).status, 201);
  await released;
  await editor.answered(first);
  await owner.answered(owner.write({ kind: 'create', object: note() }));
  assert.equal((await ask(f.editor)).status, 201, 'une place rendue sert de nouveau');
});

test('un regroupement joué par un poste nomme ses zones dans la langue de la page et suit le plan préparé', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const page = await f.join(f.owner, id);
  const notes = ['prix du billet', 'prix du train', 'accueil'].map((text, index) => ({ ...note(text), x: 200 * index, color: ['#aabbcc', '#ffe39b', '#ffe39b'][index] }));
  for (const object of notes) await page.answered(page.write({ kind: 'create', object }));
  const preview = async (kind, language, more) => {
    const { status, data } = await request(f.app.url, `/api/boards/${id}/note-${kind}-clusters/preview`, { cookie: f.owner.cookie, method: 'POST',
      body: { draftScope: page.scope, requestId: randomUUID(), noteIds: notes.map(note => note.id), ...more }, headers: { 'X-Canevif-Account': f.owner.id, 'X-Canevif-Language': language } });
    assert.equal(status, 200, data.code);
    return data.preview.groups.map(({ frame }) => frame.text);
  };
  assert.deepEqual(await preview('color', 'en', { titles: null }), ['Group 1', 'Group 2']);
  assert.deepEqual(await preview('color', 'fr', { titles: null }), ['Groupe 1', 'Groupe 2']);
  assert.ok((await preview('keyword', 'en')).includes('No shared keyword'));
});

test('un visiteur qui écrit, commente et vote n’attend pas le tableau voisin', { timeout: 60_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Nour');
  const object = visitorSticky(0, 0);
  const [first, second] = [await server.board(owner, 'Voisin'), await server.board(owner, 'Atelier', [object])];
  const link = await server.link(owner, second, 'contribute', { noteComments: true });
  const guest = await server.guest(link);
  const call = async (path, options) => {
    const answer = await server.call(path, options);
    assert.ok(answer.status < 300, `${path} : ${answer.status} ${answer.data?.code}`);
    return answer.data;
  };
  const page = await server.member(owner, second);
  const voting = randomUUID();
  await call(`/api/boards/${second}/voting`, { ...owner, method: 'POST', body: { action: 'start', id: voting, name: 'Priorités', votes: 2, closers: 'editors', kinds: ['sticky'], objectIds: null } });
  const generation = await guest.generation(object.id);
  const slow = await server.member(owner, first);
  let over = false;
  const { released } = await holdBoard(server.base, first, 5_000);
  void released.then(() => { over = true; });
  const late = randomUUID();
  slow.send({ type: 'op', draftScope: slow.draftScope, op: { id: late, kind: 'create', object: note() } });
  await waiting(server.base);
  const visit = { cookie: guest.cookie, headers: guest.headers, method: 'POST' };
  const added = visitorSticky(300, 0);
  assert.equal((await guest.edit([create(added)])).status, 200);
  await page.next(message => message.op?.object?.id === added.id || message.operations?.some(({ op }) => op.object?.id === added.id));
  await call('/api/visitors/comments', { ...visit, body: { id: randomUUID(), objectId: object.id, expectedCreatedRevision: generation, text: 'Bonjour' } });
  const { active } = await call('/api/visitors/voting', { ...visit, body: { action: 'vote', id: voting, expectedVersion: 0, votes: [object.id] } });
  assert.deepEqual(active.mine.votes, [object.id]);
  assert.equal(over, false, 'le visiteur a attendu le tableau voisin');
  await released;
  await slow.next(message => message.op?.id === late);
});

test('une session fermée hors du service pendant que l’écriture attend son tour : elle est refusée', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const writer = await f.join(f.editor, id);
  const { released } = await f.hold(id, 700);
  const [first, second] = [writer.write({ kind: 'create', object: note() }), writer.write({ kind: 'create', object: note() })];
  await f.waits();
  await query(f.base, 'DELETE FROM sessions WHERE user_id = $1', [f.editor.id]);
  await released;
  await writer.next(message => message.opId === second && message.code === 'unauthorized', 10_000);
  assert.ok(!(await f.recorded(f.editor, id)).includes(second));
  assert.ok(first);
});

test('deux tableaux qui suppriment et rétablissent à la fois ne se bloquent jamais', { timeout: 90_000 }, async t => {
  const f = await workshop(t);
  const boards = await Promise.all([f.board(), f.board()]);
  const writers = await Promise.all(boards.map((id, rank) => f.join(rank ? f.editor : f.owner, id)));
  const notes = Array.from({ length: 125 }, (_, index) => note(`Idée ${index}`));
  // Le premier garde déjà cent copies : chaque suppression en retire une avant d’écrire la sienne ; le second n’en retire aucune.
  const objects = JSON.stringify(notes).replaceAll("'", "''");
  await query(f.base, `BEGIN; SET LOCAL session_replication_role = replica;
    INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) SELECT b, value ->> 'id', value::text, 0, 0 FROM json_array_elements('${objects}'), unnest(ARRAY['${boards.join("','")}']) AS b;
    SET LOCAL session_replication_role = origin;
    INSERT INTO board_object_preimages (board_id, object_id, delete_revision, expires_at, byte_count, payload)
      SELECT board_id, id, -row_number() OVER (), ${Date.now() + 1_200_000}, 2, '{}' FROM (SELECT board_id, id FROM board_objects WHERE board_id = '${boards[0]}' ORDER BY id LIMIT 100) AS kept; COMMIT`);
  const kept = new Set((await query(f.base, 'SELECT object_id AS id FROM board_object_preimages')).map(({ id }) => id));
  const rest = notes.filter(({ id }) => !kept.has(id));
  await Promise.all(writers.map(async writer => {
    for (const { id } of rest) {
      const answer = await writer.answered(writer.write({ kind: 'delete', objectId: id }));
      assert.equal(answer.code, undefined);
      const added = await writer.answered(writer.write({ kind: 'create', object: note('Après') }));
      assert.equal(added.code, undefined);
    }
  }));
  await query(f.base, 'SELECT pg_stat_force_next_flush()');
  await new Promise(resolve => setTimeout(resolve, 1200));
  const [{ deadlocks }] = await query('postgres', 'SELECT deadlocks::int AS deadlocks FROM pg_stat_database WHERE datname = $1', [f.base]);
  assert.equal(deadlocks, 0);
  const [{ held, counted }] = await query(f.base, 'SELECT (SELECT count(*) FROM board_object_preimages)::int AS held, (SELECT item_count FROM board_object_recovery_totals)::int AS counted');
  assert.equal(counted, held);
});

test('un planificateur de 453 objets déplacé en rafale ne retient ni une création de tableau, ni un autre tableau', { timeout: 180_000 }, async t => {
  const f = await workshop(t);
  const [id, other] = [await f.board(), await f.board()];
  const { zone, size } = await fillPlanner(f, id, 150);
  assert.ok(size >= 453, `${size} objets`);
  const [writer, neighbour] = [await f.join(f.owner, id), await f.join(f.editor, other)];
  // Dix déplacements attendent toujours au serveur, quelle que soit sa vitesse : chaque réponse en renvoie un, un refus après un instant.
  const accepted = new Set();
  let [rank, over] = [0, false];
  const pusher = async () => {
    while (!over) {
      const x = 10 + rank++;
      const one = writer.write({ kind: 'update', objectId: zone.id, patch: { x } });
      const { code } = await writer.next(message => message.opId === one || message.op?.id === one, 60_000);
      if (code === undefined) accepted.add(x);
      else { assert.equal(code, 'rate_limited'); await delay(100); }
    }
  };
  const burst = Promise.all(Array.from({ length: 10 }, pusher));
  await until(() => accepted.size);
  /** Déplacements enregistrés pendant que cette action attendait. Un délai en secondes dirait surtout la vitesse de la machine. */
  const passed = async action => { const before = accepted.size; await action(); return accepted.size - before; };
  const seen = { created: [], written: [] };
  // Jusqu’à dix déplacements enregistrés : les actions tombent donc pendant, et pas seulement entre deux.
  while (accepted.size < 10) {
    seen.created.push(await passed(() => f.call(f.editor, '/api/boards', 'POST', { name: 'Ailleurs' })));
    seen.written.push(await passed(() => neighbour.answered(neighbour.write({ kind: 'create', object: note() }))));
    await delay(50);
  }
  over = true;
  await burst;
  assert.ok(Math.max(...seen.created) <= 3, `${seen.created} déplacements passés avant la création d’un tableau`);
  assert.ok(Math.max(...seen.written) <= 2, `${seen.written} déplacements passés avant une note du tableau voisin`);
  const { x } = JSON.parse((await query(f.base, 'SELECT payload FROM board_objects WHERE board_id = $1 AND id = $2', [id, zone.id]))[0].payload);
  assert.equal(x, Math.max(...accepted), 'chaque déplacement accepté est enregistré');
});

test('une page ancienne récrit un tableau pendant que son figeage attend : le figeage reste', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const at = address => ({ x: address * 256 + 1, y: 1 });
  const [recent, former] = [await f.join(f.owner, id, [['tableViews', '1']]), await f.join(f.editor, id)];
  const table = { id: 'grille', type: 'table', x: 0, y: 0, w: 300, h: 200, text: JSON.stringify([['a', 'b'], ['c', 'd']]) };
  await recent.answered(recent.write({ kind: 'create', object: table }));
  await f.hold(id, 700);
  recent.write({ kind: 'update', objectId: 'grille', patch: { points: [at(9201)] } });
  await f.waits();
  await former.answered(former.write({ kind: 'update', objectId: 'grille', patch: { points: [{ x: 1, y: 2 }] } }));
  const { objects } = await f.call(f.owner, `/api/boards/${id}`);
  assert.deepEqual(objects[0].points, [{ x: 1, y: 2 }, at(9201)]);
});

test('ce qui attend reste borné : ouvertures d’un compte comptées dès leur demande, sonde et autres pages servies', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const [id, other] = [await f.board(), await f.board()];
  const writer = await f.join(f.editor, id);
  const { released } = await f.hold(id, 2500);
  let over = false;
  void released.then(() => { over = true; });
  const sent = Array.from({ length: 100 }, () => writer.write({ kind: 'create', object: note() }));
  await f.waits();
  const started = performance.now();
  for (let turn = 0; turn < 10; turn++) assert.equal((await fetch(`${f.app.url}/api/ready`)).status, 200);
  assert.ok(performance.now() - started < 1500 && !over, 'la sonde n’attend pas les écritures en cours');
  // La limite est de 40 connexions par compte.
  const many = Array.from({ length: 90 }, () => connectBoard(f.app.url, other, f.owner.cookie));
  t.after(() => { for (const { socket } of many) socket.terminate(); });
  const opened = await Promise.all(many.map(live => live.open.then(() => true, () => false)));
  assert.equal(opened.filter(Boolean).length, 40);
  await writer.answered(sent.at(-1));
  assert.deepEqual(await f.recorded(f.editor, id), sent);
});

test('une page garde sa liaison pendant une longue attente, et ce qu’elle a envoyé avant de se fermer s’enregistre', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const writer = await f.join(f.editor, id);
  const { released } = await f.hold(id, 7000);
  const sent = Array.from({ length: 40 }, () => writer.write({ kind: 'create', object: note() }));
  const cursor = setInterval(() => writer.send({ type: 'presence', x: 1, y: 1 }), 42);
  await released;
  await writer.answered(sent.at(-1));
  clearInterval(cursor);
  assert.equal(writer.socket.readyState, 1, 'le curseur accumulé ne coupe personne');
  await f.hold(id, 700);
  const last = Array.from({ length: 40 }, () => writer.write({ kind: 'create', object: note() }));
  writer.socket.close();
  await until(async () => (await f.recorded(f.editor, id)).length === 80);
  assert.deepEqual(await f.recorded(f.editor, id), [...sent, ...last]);
});

test('la même opération renvoyée ne s’enregistre qu’une fois, et l’ordre d’une personne se garde entre envois groupés et seuls', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const writer = await f.join(f.editor, id);
  const object = note();
  await writer.answered(writer.write({ kind: 'create', object }));
  // Vingt-quatre personnes au moins : les déplacements se groupent, les textes de zone passent seuls.
  const crowd = await Promise.all(Array.from({ length: 24 }, () => f.join(f.owner, id)));
  const sent = [];
  for (let turn = 0; turn < 60; turn++) sent.push(turn % 7 === 6
    ? writer.write({ kind: 'create', object: note(`seul ${turn}`) }) : writer.write({ kind: 'update', objectId: object.id, patch: { x: turn } }));
  await writer.answered(sent.at(-1));
  writer.write({ id: sent[3], kind: 'update', objectId: object.id, patch: { x: 3 } });
  await writer.answered(writer.write({ kind: 'create', object: note('fin') }));
  assert.deepEqual((await f.recorded(f.editor, id)).slice(1, -1), sent);
  const [{ payload }] = await query(f.base, 'SELECT payload FROM board_objects WHERE board_id = $1 AND id = $2', [id, object.id]);
  assert.equal(JSON.parse(payload).x, 59);
  assert.equal(crowd.length, 24);
});

test('une liaison coupée pendant une écriture : la page repart de la base, et le renvoi ne double rien', { timeout: 60_000 }, async t => {
  const f = await workshop(t, { through: true });
  const id = await f.board();
  const writer = await f.join(f.editor, id);
  const op = { id: randomUUID(), kind: 'create', object: note() };
  const closed = new Promise(resolve => writer.socket.once('close', resolve));
  await f.link.loseReply('COMMIT');
  writer.write(op);
  await closed;
  await until(async () => (await fetch(`${f.app.url}/api/ready`)).status === 200);
  const again = await until(() => f.join(f.editor, id).catch(() => undefined));
  again.write(op);
  await again.answered(op.id);
  assert.deepEqual(await f.recorded(f.editor, id), [op.id]);
});

test('un travail qui sort de son tableau se rejoue sous le verrou unique, sans rien perdre', { timeout: 60_000 }, async t => {
  const database = await servedDatabase();
  const store = createStore(database.path);
  t.after(async () => { store.close(); await database.close(); });
  const user = store.createUser('Mae', `${randomUUID()}@example.test`, 'x');
  const [one, other] = ['Un', 'Autre'].map(name => store.createBoard(user.id, name).id);
  const scope = id => store.snapshot(id, user.id, { metadataOnly: true }).draftScope;
  const op = { id: randomUUID(), kind: 'create', object: note() };
  // Annoncé pour un tableau, écrit dans l’autre : la portée ne doit pas servir de verrou à ce qu’elle ne couvre pas.
  store.withinBoard(one, () => store.applyOperation(other, user.id, op, scope(other)));
  const within = store.withinBoard(one, () => store.applyOperation(one, user.id, { ...op, id: randomUUID() }, scope(one)));
  assert.equal(within.duplicate, false);
  assert.equal(store.snapshot(other, user.id).objects.length, 1);
});

test('un poste refuse de seconder un service qui a changé de main, et le service suivant attend que les postes soient partis', { timeout: 60_000 }, async t => {
  const database = await servedDatabase();
  t.after(() => database.close());
  const store = createStore(database.path);
  const desk = createStore(database.path, {}, {}, undefined, { desk: { epoch: store.serviceEpoch(), slot: 1 } });
  assert.throws(() => createStore(database.path, {}, {}, undefined, { desk: { epoch: store.serviceEpoch() - 1, slot: 2 } }), { code: 'postgres_in_use' });
  store.close();
  const waiting = new Worker(`const { createStore } = await import(${JSON.stringify(new URL('../../../server/store.mjs', import.meta.url).href)});
    const { parentPort, workerData } = await import('node:worker_threads'); const store = createStore(workerData); parentPort.postMessage('sert'); store.close();`,
  { eval: true, workerData: database.path, execArgv: ['--input-type=module', '--disable-warning=ExperimentalWarning'] });
  let serving = false;
  const served = new Promise((resolve, reject) => { waiting.once('message', () => { serving = true; resolve(); }); waiting.once('error', reject); });
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(serving, false);
  desk.close();
  await served;
});

test('un poste qui finit de s’ouvrir après la fermeture se referme, et ne retient pas le processus', { timeout: 30_000 }, async t => {
  const database = await servedDatabase();
  const store = createStore(database.path);
  t.after(async () => { store.close(); await database.close(); });
  const ports = () => process.getActiveResourcesInfo().filter(name => name === 'MessagePort').length;
  const before = ports();
  const desks = createBoardDesks({ store, dbPath: database.path, options: deskOptions([{}, {}, undefined, {}]), count: 1, onLost() {}, report() {} });
  assert.ok(ports() > before);
  await desks.close();
  assert.ok(await until(() => ports() <= before));
});

test('un poste tombé se remplace, son travail revient en erreur et les suivants aboutissent', { timeout: 60_000 }, async t => {
  const database = await servedDatabase();
  const store = createStore(database.path);
  const lost = [];
  const desks = createBoardDesks({ store, dbPath: database.path, options: deskOptions([{}, {}, undefined, {}]), count: 1, onLost: error => lost.push(error.code), report() {} });
  store.onDatabaseWrite(() => desks.settle());
  t.after(async () => { await desks.close(); store.close(); await database.close(); });
  await desks.ready;
  assert.equal(desks.parallel, true);
  const ran = (name, args, kind) => new Promise(resolve => { desks.run('tableau', name, args, (error, value) => resolve({ error, value }), kind); });
  const { error } = await ran('inconnu', [], 'write');
  assert.ok(error, 'un travail inconnu est une erreur, pas une attente');
  const order = [];
  for (let turn = 0; turn < 5; turn++) desks.run('tableau', 'group', [[]], () => order.push(turn), 'write');
  desks.settle();
  assert.deepEqual(order, [0, 1, 2, 3, 4], 'tout est revenu, dans l’ordre, avant la fin de l’attente');
  assert.deepEqual(lost, []);
  // Une longue file dont chaque travail avance ne fait tomber personne ; un travail devenu inutile ne part pas.
  const refused = await new Promise(resolve => { desks.run('tableau', 'group', () => { throw new RequestError(429, 'rate_limited', 'Trop.'); }, resolve, 'write'); });
  assert.equal(refused.code, 'rate_limited');
  // Une session coupée par l’exploitation : le poste se remplace, même si la base refuse d’abord.
  const name = nameOf(database.path);
  await query(name, `ALTER DATABASE ${name} CONNECTION LIMIT 0`);
  await query(name, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = 'service_canevif'");
  await new Promise(resolve => setTimeout(resolve, 1500));
  await query(name, `ALTER DATABASE ${name} CONNECTION LIMIT -1`);
  const back = await until(async () => { const { error: failure } = await ran('group', [[]], 'write').then(() => ran('typing', [[]], 'read')); return !failure; });
  assert.ok(back);
});

test('une écriture du fil principal renonce plutôt que de dormir sans fin, et les postes continuent', { timeout: 90_000 }, async t => {
  const f = await workshop(t);
  const [id, other] = [await f.board(), await f.board()];
  const writer = await f.join(f.editor, id);
  // Chaque écriture cède après vingt secondes derrière un verrou : deux de suite dépassent ce que le fil principal accepte.
  const { released } = await f.hold(id, 45_000);
  const first = writer.write({ kind: 'create', object: note() });
  await f.waits();
  const sent = writer.write({ kind: 'create', object: note() });
  await new Promise(resolve => setTimeout(resolve, 300));
  const started = performance.now();
  const { status } = await request(f.app.url, '/api/boards', { cookie: f.editor.cookie, method: 'POST', body: { name: 'Pendant ce temps' }, headers: { 'X-Canevif-Account': f.editor.id } });
  const waited = performance.now() - started;
  assert.ok(status >= 500 && waited < 33_000, `${status} après ${Math.round(waited)} ms`);
  const quick = await f.join(f.editor, other);
  await quick.answered(quick.write({ kind: 'create', object: note() }));
  await released;
  await Promise.all([writer.answered(first), writer.answered(sent)]);
});

test('un refus traverse les fils avec son code, ses champs et sa phrase à traduire', () => {
  const inner = phrase('les notes');
  const refusal = Object.assign(new RequestError(409, 'grid_full', phrase('Il ne reste pas de place pour {quoi}.', { quoi: inner })), { retryAfter: 3 });
  const back = receivedError(structuredClone(sentError(refusal)));
  assert.ok(back instanceof RequestError);
  assert.deepEqual([back.status, back.code, back.retryAfter, back.message], [409, 'grid_full', 3, refusal.message]);
  assert.equal(back.spoken.template, refusal.spoken.template);
  assert.equal(back.spoken.values.quoi.template, inner.template);
  const other = receivedError(structuredClone(sentError(Object.assign(new Error('base'), { code: 'ERR_SQLITE_ERROR', errcode: 5 }))));
  assert.deepEqual([other instanceof RequestError, other.code, other.errcode], [false, 'ERR_SQLITE_ERROR', 5]);
});

test('le nombre de postes se règle, et un fichier SQLite n’en a pas', () => {
  assert.equal(deskCount({ CANEVIF_BOARD_DESKS: '0' }), 0);
  assert.ok(deskCount({}) >= 2);
  assert.throws(() => deskCount({ CANEVIF_BOARD_DESKS: '99' }), /0 à 8/u);
  assert.equal(deskOptions([{ clock() {} }]), undefined, 'un essai qui prête ses fonctions reste sur place');
});
