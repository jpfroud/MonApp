/**
 * Les gestes qui touchent des centaines d’objets se jouent dans un poste (server/board-desks.mjs) : le reste du service répond pendant ce
 * temps. `stalled` retient la base d’une autre session : le geste attend vraiment, et la réponse d’à côté ne dépend pas de la machine.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { defaultPrivateNoteStyle, packPrivateNote } from '../../../server/private-note-style.mjs';
import { account, connectBoard, request, startServer } from '../../product/support.mjs';
import { servedDatabase } from '../served.mjs';
import { folder, query, serviceBase, until } from './support.mjs';

const undo = [];
before(async () => {
  const model = await serviceBase({ after: work => undo.unshift(work) }, { contracts: ['workspace-administration'] });
  process.env.CANEVIF_TEST_SERVED = model.name;
});
after(async () => { for (const work of undo) await work(); });

const note = (n, more) => ({ id: randomUUID(), type: 'sticky', x: n % 50 * 200, y: Math.floor(n / 50) * 200, w: 160, h: 160, text: `Idée ${n}`, color: '#fff2a8', ...more });
const linkFormats = { 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': '11', 'X-Canevif-Synced-Text-Formats': '1' };

async function studio(t) {
  const database = await servedDatabase();
  const app = await startServer(database.path);
  const base = new URL(database.path).pathname.slice(1);
  const lives = [];
  t.after(async () => { for (const live of lives) live.socket.terminate(); await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['Nour', 'Luc'].map(name => account(app.url, name)));
  const ask = (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id, ...headers } });
  const call = async (...args) => {
    const { status, data } = await ask(...args);
    assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`);
    return data;
  };
  return {
    app, base, owner, editor, ask, call,
    async board(objects = [], shared = true) {
      const { board: { id } } = await call(owner, '/api/boards', 'POST', { name: 'Atelier' });
      if (shared) await call(owner, `/api/boards/${id}/share`, 'POST', { email: editor.email, role: 'editor' });
      if (objects.length) await query(base, `INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) SELECT $1, value ->> 'id', value::text, 0, 0 FROM json_array_elements($2::json)`, [id, JSON.stringify(objects)]);
      return id;
    },
    async join(person, id) {
      const live = connectBoard(app.url, id, person.cookie);
      lives.push(live);
      const frames = [];
      live.socket.on('message', raw => frames.push(JSON.parse(raw)));
      await live.open;
      const { draftScope } = await live.next(({ type }) => type === 'snapshot');
      return { live, frames, draftScope };
    },
    /** Pendant que `table` est verrouillée, le geste attend ; le service, lui, répond. `meanwhile` se joue pendant cette attente, avant qu’elle finisse. */
    async stalled(table, gesture, meanwhile = () => {}) {
      const client = new pg.Client({ host: folder, user: 'canevif', database: base });
      await client.connect();
      try {
        await client.query(`BEGIN; LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
        let over = false;
        const running = gesture().finally(() => { over = true; });
        running.catch(() => {});
        await until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE NOT granted AND relation IS NOT NULL AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).length);
        for (let n = 0; n < 3; n++) assert.equal((await fetch(`${app.url}/api/health`, { signal: AbortSignal.timeout(3000) })).status, 200);
        await meanwhile();
        assert.equal(over, false, 'le geste attend encore');
        await client.query('COMMIT');
        return await running;
      } finally { await client.end(); }
    },
  };
}

async function round(f, count, anonymous) {
  const id = await f.board();
  const { round: { id: roundId } } = await f.call(f.owner, `/api/boards/${id}/private-workshop`, 'POST', { action: 'start', anonymous, allowOthersToClose: false });
  const rows = Array.from({ length: count }, (_, n) => ({ u: (n % 2 ? f.owner : f.editor).id, id: randomUUID(), t: packPrivateNote(`Avis ${n}`, defaultPrivateNoteStyle), x: n % 10 * 200, y: Math.floor(n / 10) * 200 }));
  await query(f.base, `INSERT INTO private_workshop_notes (round_id, user_id, id, status, text, x, y)
    SELECT $1, v ->> 'u', v ->> 'id', 'pending', v ->> 't', (v ->> 'x')::float8, (v ->> 'y')::float8 FROM json_array_elements($2::json) v`, [roundId, JSON.stringify(rows)]);
  return { id, close: () => f.call(f.owner, `/api/boards/${id}/private-workshop`, 'POST', { action: 'close', roundId }) };
}

test('a crowded round is revealed in small parts, without authors, and the service answers meanwhile', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const { id, close } = await round(f, 120, true);
  const { frames, live } = await f.join(f.editor, id);
  await f.stalled('board_operations', close);
  await live.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  const parts = frames.filter(({ type }) => type === 'ops').map(({ operations }) => operations);
  assert.ok(parts.length >= 5 && parts.every(part => part.length <= 25), parts.map(part => part.length).join());
  const all = parts.flat();
  assert.equal(new Set(all.map(({ op }) => op.object.text)).size, 120);
  assert.deepEqual(new Set(all.map(({ userId }) => userId)), new Set(['private-workshop']));
  for (const person of [f.owner, f.editor]) assert.ok(!JSON.stringify(parts).includes(person.id), 'aucun auteur');
  assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE board_id = $1 AND kind = 'object'", [id]))[0].n, 120, 'chaque post-it se cherche');
});

test('a crowded reveal stopped midway keeps the rest private and goes on when asked again', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const { id, close } = await round(f, 60, false);
  await query(f.base, `CREATE FUNCTION panne() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM board_operations WHERE board_id = NEW.board_id) >= 30 THEN RAISE EXCEPTION 'panne'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER panne BEFORE INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION panne()`);
  await assert.rejects(close());
  const pending = async () => (await query(f.base, "SELECT count(*)::int AS n FROM private_workshop_notes WHERE status = 'pending'"))[0].n;
  assert.equal(await pending(), 35, 'une part entière est parue, la suivante pas du tout');
  assert.ok((await f.call(f.editor, `/api/boards/${id}/private-workshop`)).round, 'la manche reste ouverte');
  await query(f.base, 'DROP TRIGGER panne ON board_operations');
  await close();
  const { objects } = await f.call(f.owner, `/api/boards/${id}`);
  assert.equal(new Set(objects.map(({ text }) => text)).size, 60);
  assert.equal(objects.length, 60, 'aucun post-it perdu ni doublé');
});

test('reopening an archived board indexes it again while the service answers', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)));
  await f.call(f.owner, `/api/boards/${id}/archive`, 'POST', {});
  assert.equal((await f.ask(f.editor, `/api/boards/${id}/restore`, 'POST', {})).status, 404, 'seule la personne propriétaire rouvre');
  const { board } = await f.stalled('library_search_documents', () => f.call(f.owner, `/api/boards/${id}/restore`, 'POST', {}));
  assert.equal(board.id, id);
  assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE board_id = $1 AND kind = 'object'", [id]))[0].n, 700);
});

test('a large placement is undone while the service answers, and leaves nothing behind', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board();
  const { draftScope } = await f.join(f.owner, id);
  const place = randomUUID();
  const send = body => f.call(f.owner, `/api/boards/${id}/scene-placements`, 'POST', { draftScope, ...body });
  await send({ action: 'place', id: place, scene: { objects: Array.from({ length: 180 }, (_, n) => note(n)) } });
  const count = async (table, where = '') => (await query(f.base, `SELECT count(*)::int AS n FROM ${table} WHERE board_id = $1 ${where}`, [id]))[0].n;
  assert.equal(await count('library_search_documents', "AND kind = 'object'"), 180);
  await f.stalled('board_text_backgrounds', () => send({ action: 'undo', id: randomUUID(), previousId: place }));
  assert.equal(await count('board_objects', "AND deleted = 0 AND id !~ '^~'"), 0);
  assert.equal(await count('library_search_documents', "AND kind = 'object'"), 0);
});

test('a withdrawn placement comes back in a few writes, whatever its size, except for what someone touched', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board();
  const { draftScope, live } = await f.join(f.owner, id);
  const place = randomUUID();
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 9000, w: 900, h: 900, text: 'Zone' };
  const bold = { id: randomUUID(), type: 'text', x: 0, y: -300, w: 300, h: 60, text: 'En gras' };
  const notes = Array.from({ length: 240 }, (_, n) => note(n, { locked: false, frameParentId: null, ...(n < 40 && { y: 9100, frameParentId: zone.id }) }));
  const scene = { objects: [zone, bold, ...notes], textFormats: [{ objectId: bold.id, format: { version: 1, label: { basis: 'En gras', runs: [{ start: 0, end: 2, bold: true }] } } }] };
  const send = body => f.call(f.owner, `/api/boards/${id}/scene-placements`, 'POST', { draftScope, ...body });
  const seen = async () => { const { objects } = await f.call(f.owner, `/api/boards/${id}`); return objects.map(({ id: at, text, frameParentId = null }) => JSON.stringify([at, text, frameParentId])).toSorted(); };
  await send({ action: 'place', id: place, scene });
  const before = await seen();
  // Supprimé à la main avant le retrait, un post-it a sa copie de secours : il revient par le chemin d’un seul objet.
  live.send({ type: 'op', draftScope, op: { id: randomUUID(), kind: 'delete', objectId: notes[100].id } });
  await live.next(({ op }) => op?.objectId === notes[100].id);
  const written = await counted(f, 'board_objects', 'UPDATE');
  await send({ action: 'undo', id: randomUUID(), previousId: place });
  assert.deepEqual(await seen(), []);
  await send({ action: 'place', id: randomUUID(), scene });
  const { statements } = await written();
  assert.ok(statements < 14, `${statements} écritures`);
  assert.deepEqual(await seen(), before);
  assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE board_id = $1 AND kind = 'object'", [id]))[0].n, 242);
  assert.equal((await query(f.base, 'SELECT count(*)::int AS n FROM board_rich_text WHERE board_id = $1 AND format IS NOT NULL', [id]))[0].n, 1);
});

test('the unlock-all preview counts groups and refuses a group with one protected member, off the main thread', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const [whole, hidden] = [randomUUID(), randomUUID()];
  const id = await f.board([
    ...Array.from({ length: 10 }, (_, n) => note(n, { locked: true, groupId: whole })),
    ...Array.from({ length: 5 }, (_, n) => note(n, { locked: true, groupId: hidden })), note(6, { groupId: hidden, opacity: 0 }),
    note(7, { locked: true }), note(8),
  ], false);
  const { draftScope } = await f.join(f.owner, id);
  const ask = () => f.call(f.owner, `/api/boards/${id}/object-lock?all=1`, 'GET', undefined, { 'X-Canevif-Draft-Scope': draftScope });
  const { preview } = await f.stalled('board_facilitator_locks', ask);
  assert.deepEqual([preview.count, preview.skippedCount, preview.protectedCount], [11, 5, 0]);
  assert.match(preview.version, /^[0-9a-f]{64}$/u);
});

test('linked copies are read off the main thread; a source withdrawn meanwhile is not sent', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const frame = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 12_000, h: 3000, text: 'Zone' };
  const source = await f.board([frame, ...Array.from({ length: 300 }, (_, n) => note(n, { frameParentId: frame.id, text: `n${n}`, y: 100 + Math.floor(n / 50) * 200 }))]);
  const target = await f.board();
  const { draftScope } = await f.join(f.owner, target);
  await f.call(f.owner, `/api/boards/${target}/synced-copies`, 'POST', { id: randomUUID(), sourceBoardId: source, sourceObjectId: frame.id, draftScope, x: 0, y: 0 });
  const path = `/api/boards/${target}/synced-copies`;
  const whole = await f.call(f.editor, path, 'GET', undefined, linkFormats);
  assert.equal(whole.materials[0].content.framePreview.objects.length, 300);
  const [{ id: copy }] = whole.copies;

  const withdrawn = await f.stalled('board_rich_text', () => f.ask(f.editor, path, 'GET', undefined, linkFormats),
    () => query(f.base, 'DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [source, f.editor.id]));
  assert.equal(withdrawn.data.materials?.[0], undefined, `${withdrawn.status}`);
  assert.ok(!JSON.stringify(withdrawn.data).includes('n299'));

  // Une copie inconnue ou une empreinte fausse se refuse sans préparer aucun contenu : ces lectures-là attendraient la table verrouillée.
  const client = new pg.Client({ host: folder, user: 'canevif', database: f.base });
  await client.connect();
  try {
    await client.query('BEGIN; LOCK TABLE board_rich_text IN ACCESS EXCLUSIVE MODE');
    for (const id of [randomUUID(), copy]) {
      const witness = encodeURIComponent(`"linked-${'a'.repeat(64)}"`);
      const { status, data } = await f.ask(f.owner, `${path}/${id}?view=cell-link&account=${f.owner.id}&witness=${witness}&row=1&column=0&start=0&end=1`);
      assert.deepEqual([status, data.code], [409, 'synced_cell_link_changed']);
    }
  } finally { await client.end(); }
});

test('a large board is imported, copied and reopened from a version while the service answers', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const objects = Array.from({ length: 700 }, (_, n) => note(n));
  const importId = randomUUID();
  const send = () => f.call(f.owner, '/api/boards/import', 'POST', { name: 'Reprise', importId, objects });
  const { board } = await f.stalled('library_search_documents', send);
  assert.equal((await send()).board.id, board.id, 'la même demande ne crée rien de plus');
  const copy = await f.stalled('library_search_documents', () => f.call(f.owner, `/api/boards/${board.id}/duplicate`, 'POST', {}));
  const { version } = await f.call(f.owner, `/api/boards/${board.id}/versions`, 'POST', { name: 'Étape' });
  // Une réponse perdue : la même demande rend la copie déjà faite, une autre en fait une nouvelle.
  const again = async (path, body) => {
    const [one, two] = await Promise.all([1, 2].map(() => f.call(f.owner, path, 'POST', body)));
    assert.equal(one.board.id, two.board.id);
    assert.equal((await f.call(f.owner, path, 'POST', body)).board.id, one.board.id);
    assert.notEqual((await f.call(f.owner, path, 'POST', { ...body, requestId: randomUUID() })).board.id, one.board.id);
    assert.equal((await f.ask(f.owner, path, 'POST', { ...body, name: 'Autre' })).status, 409);
  };
  await again(`/api/boards/${board.id}/duplicate`, { name: 'Double', requestId: randomUUID() });
  await again(`/api/boards/${board.id}/versions/${version.id}`, { name: 'Étape reprise', requestId: randomUUID() });
  const reopened = await f.stalled('library_search_documents', () => f.call(f.owner, `/api/boards/${board.id}/versions/${version.id}`, 'POST', {}));
  for (const { id } of [board, copy.board, reopened.board]) {
    const { objects: found } = await f.call(f.owner, `/api/boards/${id}`);
    assert.deepEqual(found.map(({ text }) => text), objects.map(({ text }) => text), 'tout y est, dans l’ordre');
    assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE board_id = $1 AND kind = 'object'", [id]))[0].n, 700);
  }
  assert.equal((await query(f.base, 'SELECT count(*)::int AS n FROM board_batch_import_stages'))[0].n, 0, 'aucune préparation ne reste');
});

test('a copy stopped midway, or whose right is withdrawn midway, never appears and is cleared', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)));
  await query(f.base, `INSERT INTO board_rich_text (board_id, object_id, created_revision, format) SELECT board_id, id, created_revision,
    json_build_object('version', 1, 'label', json_build_object('basis', payload::json ->> 'text', 'runs', '[{"start":0,"end":4,"bold":true}]'::json))::text FROM board_objects WHERE board_id = $1`, [id]);
  const boards = async () => (await f.call(f.owner, '/api/boards')).boards.length;
  const before = await boards();
  await query(f.base, `CREATE FUNCTION panne() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM board_objects WHERE board_id = NEW.board_id) >= 600 THEN RAISE EXCEPTION 'panne'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER panne BEFORE INSERT ON board_objects FOR EACH ROW EXECUTE FUNCTION panne()`);
  assert.equal((await f.ask(f.owner, `/api/boards/${id}/duplicate`, 'POST', {})).status, 500);
  await query(f.base, 'DROP TRIGGER panne ON board_objects');
  assert.equal(await boards(), before);
  // La session se ferme pendant la préparation : la part suivante est refusée, et rien ne paraît.
  await query(f.base, `CREATE FUNCTION sortie() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.archived = 2 AND EXISTS (SELECT 1 FROM board_objects WHERE board_id = NEW.id) THEN DELETE FROM sessions WHERE user_id = '${f.owner.id}'; END IF; RETURN NULL; END $$;
    CREATE TRIGGER sortie AFTER UPDATE ON boards FOR EACH ROW EXECUTE FUNCTION sortie()`);
  assert.equal((await f.ask(f.owner, `/api/boards/${id}/duplicate`, 'POST', {})).status, 401);
  await query(f.base, 'DROP TRIGGER sortie ON boards');
  assert.equal((await query(f.base, 'SELECT count(*)::int AS n FROM boards WHERE archived = 0'))[0].n, before);
  assert.ok((await query(f.base, 'SELECT count(*)::int AS n FROM board_rich_text t JOIN boards b ON b.id = t.board_id WHERE b.archived = 2'))[0].n, 'mise en forme comprise');
  await query(f.base, "UPDATE boards SET updated_at = '1970-01-01T00:00:00.000Z' WHERE archived = 2"); // Le délai, passé.
  await until(async () => !(await query(f.base, 'SELECT id FROM boards WHERE archived = 2')).length, 45_000);
});

/** Compte, dans `table`, les écritures de `what` : { statements, transactions }, pour un tableau ou pour tous. */
async function counted(f, table, what = 'INSERT') {
  await query(f.base, `CREATE TABLE essai_compte (tx bigint); GRANT ALL ON essai_compte TO PUBLIC;
    CREATE FUNCTION essai_compter() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO essai_compte VALUES (txid_current()); RETURN NULL; END $$;
    CREATE TRIGGER essai_compter AFTER ${what} ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION essai_compter()`);
  return async () => (await query(f.base, 'SELECT count(*)::int AS statements, count(DISTINCT tx)::int AS transactions FROM essai_compte'))[0];
}

test('a large archived board is indexed again in short parts, out of sight, before it comes back', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)));
  await f.call(f.owner, `/api/boards/${id}/archive`, 'POST', {});
  const written = await counted(f, 'library_search_documents');
  await f.call(f.owner, `/api/boards/${id}/restore`, 'POST', {});
  assert.ok((await written()).transactions >= 3, 'au moins une transaction par part');
  assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE board_id = $1 AND kind = 'object'", [id]))[0].n, 700);
  assert.equal((await query(f.base, 'SELECT count(*)::int AS n FROM boards WHERE archived = 2'))[0].n, 0, 'aucun reste');
  const found = async person => (await f.call(person, '/api/search', 'POST', { query: 'Idée' })).results.filter(({ boardId }) => boardId === id).length;
  assert.ok(await found(f.owner));
  assert.equal(await found(f.editor), 0, 'la personne invitée avant l’archive ne retrouve rien');
});

test('a restore that fails in the end leaves the board archived, and nothing to find', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)));
  await f.call(f.owner, `/api/boards/${id}/archive`, 'POST', {});
  await query(f.base, `CREATE FUNCTION panne() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'panne'; END $$;
    CREATE TRIGGER panne BEFORE UPDATE ON boards FOR EACH ROW WHEN (OLD.archived = 1 AND NEW.archived = 0) EXECUTE FUNCTION panne()`);
  assert.ok((await f.ask(f.owner, `/api/boards/${id}/restore`, 'POST', {})).status >= 500);
  assert.equal((await query(f.base, 'SELECT archived FROM boards WHERE id = $1', [id]))[0].archived, '1');
  assert.deepEqual((await f.call(f.owner, '/api/search', 'POST', { query: 'Idée' })).results, [], 'le tableau caché ne se cherche pas');
  await query(f.base, 'DROP TRIGGER panne ON boards');
  await f.call(f.owner, `/api/boards/${id}/restore`, 'POST', {});
  assert.ok((await f.call(f.owner, '/api/search', 'POST', { query: 'Idée' })).results.length);
});

test('a comment followed by a whole room is announced in a fixed number of writes, and each inbox keeps its last thousand', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board([note(0)]);
  const people = await Promise.all(Array.from({ length: 6 }, (_, n) => account(f.app.url, `Suivi ${n}`)));
  for (const person of people) await f.call(f.owner, `/api/boards/${id}/share`, 'POST', { email: person.email, role: 'editor' });
  await query(f.base, 'INSERT INTO comment_follow_all (board_id, user_id) SELECT $1, value FROM unnest($2::text[]) value', [id, people.map(person => person.id)]);
  const say = text => f.call(f.owner, `/api/boards/${id}/comments`, 'POST', { text, x: 0, y: 0 });
  await say('Premier');
  await query(f.base, `INSERT INTO comments (id, board_id, user_id, body, resolved, created_at) SELECT 'ancien-' || n, $1, $2, 'Ancien', 0, '2026-01-01T00:00:00.000Z' FROM generate_series(1, 1100) n`, [id, f.owner.id]);
  // Une boîte déjà pleine, une autre d’un avis de moins que la limite.
  await query(f.base, `INSERT INTO notifications (id, recipient_id, board_id, comment_id, kind) SELECT gen_random_uuid()::text, r.id, $1, 'ancien-' || n, 'board-comment'
    FROM (VALUES ($2::text, 1100), ($3::text, 998)) r(id, total), generate_series(1, r.total) n`, [id, people[0].id, people[1].id]);
  const written = await counted(f, 'notifications');
  await say('Second');
  assert.equal((await written()).statements, 1);
  const kept = new Map((await query(f.base, 'SELECT recipient_id, count(*)::int AS n FROM notifications GROUP BY recipient_id')).map(row => [row.recipient_id, row.n]));
  assert.deepEqual(people.map(person => kept.get(person.id)), [1000, 1000, 2, 2, 2, 2]);
  for (const person of people) assert.equal((await f.call(person, '/api/notifications')).notifications[0].snippet, 'Second');
  assert.equal(kept.get(f.owner.id), undefined, 'l’auteur ne reçoit rien');
});

test('a large board with a video is copied in short parts, the video with a file of its own', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)), false);
  const { draftScope } = await f.join(f.owner, id);
  const file = randomUUID();
  const sent = await fetch(`${f.app.url}/api/boards/${id}/attachments/${file}`, { method: 'PUT', body: await readFile(new URL('../../support/short-board-clip.webm', import.meta.url)),
    headers: { Cookie: f.owner.cookie, 'X-Canevif-Account': f.owner.id, 'X-Canevif-Draft-Scope': draftScope, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent('Clip.webm') } });
  assert.ok(sent.ok, `${sent.status} ${await sent.text()}`);
  await query(f.base, 'INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES ($1, $2, $3, 0, 0)',
    [id, 'clip', JSON.stringify({ id: 'clip', type: 'video', x: 0, y: -900, w: 640, h: 360, text: 'Clip', attachmentId: file })]);
  const written = await counted(f, 'board_objects');
  const { board: copy } = await f.call(f.owner, `/api/boards/${id}/duplicate`, 'POST', {});
  assert.ok((await written()).transactions >= 3);
  const { objects } = await f.call(f.owner, `/api/boards/${copy.id}`);
  assert.equal(objects.length, 701);
  const { attachmentId } = objects.find(({ type }) => type === 'video');
  assert.ok(attachmentId && attachmentId !== file);
  const read = await fetch(`${f.app.url}/api/boards/${copy.id}/attachments/${attachmentId}`, { headers: { Cookie: f.owner.cookie, 'X-Canevif-Account': f.owner.id } });
  assert.equal(read.status, 200);
  await read.arrayBuffer();
});

test('a restore that would be refused prepares nothing', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const { organization: { id: organizationId } } = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Espace' });
  const { token } = await f.call(f.owner, `/api/organizations/${organizationId}/invites`, 'POST', {}, { 'X-Canevif-Account': f.owner.id });
  await f.call(f.editor, '/api/organization-invites/redeem', 'POST', { token });
  const { board: { id } } = await f.call(f.editor, '/api/boards', 'POST', { name: 'Mien' });
  await query(f.base, `INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) SELECT $1, value ->> 'id', value::text, 0, 0 FROM json_array_elements($2::json)`, [id, JSON.stringify(Array.from({ length: 700 }, (_, n) => note(n)))]);
  await query(f.base, 'INSERT INTO organization_boards (board_id, organization_id) VALUES ($1, $2)', [id, organizationId]);
  await f.call(f.editor, `/api/boards/${id}/archive`, 'POST', {});
  // Quarante tableaux hors salon : la place est prise.
  await query(f.base, `INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color) SELECT 'plein-' || n, 'Plein', $1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '#ffffff' FROM generate_series(1, 40) n`, [f.editor.id]);
  await query(f.base, "INSERT INTO organization_boards (board_id, organization_id) SELECT 'plein-' || n, $1 FROM generate_series(1, 40) n", [organizationId]);
  const written = await counted(f, 'library_search_documents');
  for (let n = 0; n < 3; n++) {
    const { status, data } = await f.ask(f.editor, `/api/boards/${id}/restore`, 'POST', {});
    assert.ok(status >= 400 && status < 500, `${status} ${data?.code}`);
  }
  assert.equal((await f.ask(f.owner, `/api/boards/${id}/restore`, 'POST', {})).status, 404);
  assert.equal((await written()).statements, 0);
  assert.equal((await query(f.base, 'SELECT count(*)::int AS n FROM boards WHERE archived = 2'))[0].n, 0);
});

test('a favourite and a grid of notes wait for the board in their own turn, and the service answers', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const notes = [note(0), note(1)];
  const id = await f.board(notes);
  const { draftScope } = await f.join(f.owner, id);
  await f.stalled('board_operations', () => f.call(f.owner, `/api/boards/${id}/grid-areas`, 'POST', { id: randomUUID(), draftScope, observedRevision: 0,
    areas: [{ id: 'grille', expected: null, next: { x: 0, y: 0, w: 400, text: '', noteIds: notes.map(one => one.id) } }],
    notes: notes.map(({ id: noteId, x, y, w, h }) => ({ id: noteId, expected: { x, y, w, h, parentId: null } })) }));
  assert.deepEqual(await f.stalled('board_favorites', () => f.call(f.editor, `/api/boards/${id}/favorite`, 'PUT')), { favorite: true });
});

test('an export with nothing to record waits for nobody, and the first of the day is recorded once', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const { organization: { id: organizationId } } = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Espace' });
  const [shared, personal] = await Promise.all([{ organizationId }, {}].map(async place => (await f.call(f.owner, '/api/boards', 'POST', { name: 'À exporter', ...place })).board.id));
  const archive = id => f.call(f.owner, `/api/boards/${id}/native-archive`);
  const lines = async () => (await query(f.base, "SELECT count(*)::int AS n FROM organization_audit WHERE type = 'board.exported'"))[0].n;
  await archive(shared);
  assert.equal(await lines(), 1);
  // Une autre écriture tient le verrou commun à tous les tableaux.
  const client = new pg.Client({ host: folder, user: 'canevif', database: f.base });
  await client.connect();
  try {
    await client.query('BEGIN; SELECT pg_advisory_xact_lock(1)');
    const late = AbortSignal.timeout(4000);
    await Promise.race([Promise.all([archive(personal), archive(shared)]), new Promise((_, reject) => { late.onabort = () => reject(new Error('l’export attend')); })]);
    await client.query('COMMIT');
  } finally { await client.end(); }
  assert.equal(await lines(), 1);
});

test('contents placed and withdrawn on several boards at once keep their own texts and never block each other', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const boards = await Promise.all(Array.from({ length: 4 }, async (_, n) => {
    const person = n % 2 ? f.editor : f.owner;
    const { board: { id } } = await f.call(person, '/api/boards', 'POST', { name: `Pose ${n}` });
    const { draftScope } = await f.join(person, id);
    return { id, person, word: `motdu${'abcd'[n]}`, send: body => f.call(person, `/api/boards/${id}/scene-placements`, 'POST', { draftScope, ...body }) };
  }));
  const found = async ({ person, word }) => (await f.call(person, '/api/search', 'POST', { query: word })).results.filter(({ kind }) => kind === 'object');
  for (let round = 0; round < 2; round++) {
    const places = boards.map(() => randomUUID());
    await Promise.all(boards.map(({ send, word }, n) => send({ action: 'place', id: places[n], scene: { objects: Array.from({ length: 60 }, (_, rank) => note(rank, { text: `${word} ${rank}` })) } })));
    for (const board of boards) {
      const results = await found(board);
      assert.ok(results.length && results.every(({ boardId }) => boardId === board.id), board.word);
    }
    await Promise.all(boards.map(({ send }, n) => send({ action: 'undo', id: randomUUID(), previousId: places[n] })));
    for (const board of boards) assert.deepEqual(await found(board), []);
  }
  assert.equal((await query(f.base, "SELECT count(*)::int AS n FROM library_search_documents WHERE kind = 'object'"))[0].n, 0);
});

test('a large copy keeps the view and the settings its objects had, whatever changes meanwhile', { timeout: 60_000 }, async t => {
  const f = await studio(t);
  const id = await f.board(Array.from({ length: 700 }, (_, n) => note(n)));
  await f.call(f.owner, `/api/boards/${id}/start-view`, 'PUT', { x: 10, y: 20, zoom: 1 });
  const copy = await f.stalled('library_search_documents', () => f.call(f.owner, `/api/boards/${id}/duplicate`, 'POST', {}),
    () => query(f.base, 'UPDATE board_start_views SET x = 900, y = 900 WHERE board_id = $1', [id]));
  assert.deepEqual(await query(f.base, 'SELECT x, y, zoom FROM board_start_views WHERE board_id = $1', [copy.board.id]), [{ x: 10, y: 20, zoom: 1 }]);
  assert.deepEqual(await query(f.base, 'SELECT x, y FROM board_start_views WHERE board_id = $1', [id]), [{ x: 900, y: 900 }]);
});
