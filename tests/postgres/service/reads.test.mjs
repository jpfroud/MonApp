/**
 * Les lectures demandées par HTTP (server/board-reads.mjs) : un export ou une recherche qui dure ne fait attendre personne d’autre, et rien
 * ne part à qui a perdu sa session ou son accès pendant la lecture. `freeze` verrouille une table depuis une autre session de PostgreSQL :
 * la lecture partie attend vraiment, dans la base.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { account, connectBoard, request, startServer } from '../../product/support.mjs';
import { servedDatabase } from '../served.mjs';
import { folder, query, serviceBase, until } from './support.mjs';

const undo = [];
before(async () => {
  const model = await serviceBase({ after: work => undo.unshift(work) }, { contracts: ['workspace-administration'] });
  process.env.CANEVIF_TEST_SERVED = model.name;
});
after(async () => { for (const work of undo) await work(); });

async function library(t) {
  const database = await servedDatabase();
  const app = await startServer(database.path);
  const base = new URL(database.path).pathname.slice(1);
  const lives = [];
  t.after(async () => { for (const live of lives) live.socket.terminate(); await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Nour', 'Luc', 'Ana'].map(name => account(app.url, name)));
  const ask = (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id, ...headers } });
  const call = async (...args) => {
    const { status, data } = await ask(...args);
    assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${status} ${data?.code}`);
    return data;
  };
  const board = async name => {
    const { board: { id } } = await call(owner, '/api/boards', 'POST', { name });
    for (const { email } of [editor, reader]) await call(owner, `/api/boards/${id}/share`, 'POST', { email, role: 'editor' });
    return id;
  };
  return {
    app, base, owner, editor, reader, ask, call, board,
    async join(person, id) {
      const live = connectBoard(app.url, id, person.cookie);
      lives.push(live);
      await live.open;
      const { draftScope } = await live.next(({ type }) => type === 'snapshot');
      return { async write(object) {
        const op = { id: randomUUID(), kind: 'create', object };
        live.send({ type: 'op', draftScope, op });
        const answer = await live.next(message => message.op?.id === op.id || message.id === op.id || message.operationId === op.id, 10_000);
        assert.equal(answer.type, 'op', answer.code);
      } };
    },
    /** Rend cette table illisible jusqu’à l’appel de la fonction rendue ; en mode SHARE, elle se lit encore mais ne s’écrit plus. */
    async freeze(table, mode = 'ACCESS EXCLUSIVE') {
      const client = new pg.Client({ host: folder, user: 'canevif', database: base });
      await client.connect();
      await client.query(`BEGIN; LOCK TABLE ${table} IN ${mode} MODE`);
      let open = true;
      const thaw = async () => { if (!open) return; open = false; await client.query('ROLLBACK'); await client.end(); };
      t.after(thaw);
      return thaw;
    },
    held: count => until(async () => (await query(base, "SELECT 1 FROM pg_locks WHERE locktype = 'relation' AND NOT granted")).length >= count),
  };
}
const note = text => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text });

test('des recherches et des versions qui durent : les autres écrivent, ouvrent, listent et parcourent sans attendre', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const id = await f.board('Atelier');
  const live = await f.join(f.editor, id);
  await live.write(note('girafe'));
  const { version } = await f.call(f.owner, `/api/boards/${id}/versions`, 'POST', { name: 'Départ' });
  const thaws = [await f.freeze('library_search_fts'), await f.freeze('board_versions')];
  const slow = [f.owner, f.editor, f.reader].map(person => f.ask(person, '/api/search', 'POST', { query: 'girafe' }));
  const preview = f.ask(f.owner, `/api/boards/${id}/versions/${version.id}`);
  let over = false;
  void Promise.race([...slow, preview]).then(() => { over = true; });
  await f.held(1);
  // La personne dont la recherche dure garde le reste de l’application, sauf ses autres lectures, qui passent une à une.
  for (let turn = 0; turn < 5; turn++) await live.write({ ...note(''), type: 'rect', text: undefined, fill: '#bde9e1' });
  await f.join(f.reader, id);
  const other = await account(f.app.url, 'Zoé');
  assert.deepEqual((await f.call(other, '/api/boards')).boards, []);
  assert.equal((await f.call(other, '/api/auth/me')).user.id, other.id);
  await f.call(f.owner, `/api/boards/${id}/favorite`, 'PUT');
  assert.equal(over, false, 'tout cela a abouti pendant que les lectures attendaient');
  for (const thaw of thaws) await thaw();
  for (const { status, data } of await Promise.all(slow)) assert.deepEqual([status, data.results.map(({ excerpt }) => excerpt)], [200, ['girafe']]);
  const { status, data } = await preview;
  assert.deepEqual([status, data.version.id, data.objects.length], [200, version.id, 1]);
});

test('un accès retiré ou une session fermée pendant la lecture : le contenu ne part pas', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const id = await f.board('Réservé');
  await (await f.join(f.owner, id)).write(note('confidentiel'));
  const thaw = await f.freeze('board_covers');
  const removed = f.ask(f.editor, `/api/boards/${id}`);
  const ended = f.ask(f.reader, `/api/boards/${id}`);
  await f.held(1);
  await query(f.base, 'DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [id, f.editor.id]);
  await query(f.base, 'DELETE FROM sessions WHERE user_id = $1', [f.reader.id]);
  await thaw();
  for (const [answer, status] of [[await removed, 404], [await ended, 401]]) {
    assert.equal(answer.status, status);
    assert.ok(!JSON.stringify(answer.data).includes('confidentiel'));
  }
  assert.equal((await f.call(f.owner, `/api/boards/${id}`)).objects.length, 1);
});

test('un droit d’éditer retiré pendant la lecture des suppressions : elles ne partent pas', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const id = await f.board('Corbeille');
  const thaw = await f.freeze('board_operations');
  const deleted = f.ask(f.editor, `/api/boards/${id}/history?kind=deleted`);
  await f.held(1);
  await query(f.base, "UPDATE board_members SET role = 'viewer' WHERE board_id = $1 AND user_id = $2", [id, f.editor.id]);
  await thaw();
  assert.equal((await deleted).status, 403);
  assert.equal((await f.ask(f.editor, `/api/boards/${id}/history`)).status, 200);
});

test('un tableau quitté pendant la recherche n’y paraît plus', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const [kept, left] = [await f.board('Girafe un'), await f.board('Girafe deux')];
  const thaw = await f.freeze('library_search_fts');
  const search = f.ask(f.editor, '/api/search', 'POST', { query: 'girafe' });
  await f.held(1);
  await query(f.base, 'DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [left, f.editor.id]);
  await thaw();
  const { status, data } = await search;
  assert.deepEqual([status, data.results.map(({ boardId }) => boardId)], [200, [kept]]);
});

test('une page partie ne fait pas lire, et un compte qui insiste est arrêté', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const id = await f.board('Insistance');
  const thaw = await f.freeze('board_covers');
  const first = f.ask(f.editor, `/api/boards/${id}`);
  await f.held(1);
  const gone = Array.from({ length: 30 }, () => { const stop = new AbortController(); return { stop, sent: fetch(`${f.app.url}/api/boards/${id}`, { signal: stop.signal, headers: { Cookie: f.editor.cookie } }).catch(({ name }) => name) }; });
  const more = Array.from({ length: 90 }, () => f.ask(f.editor, `/api/boards/${id}`));
  await until(async () => (await Promise.race([Promise.any(more.map(async item => { const { status } = await item; if (status !== 429) throw new Error(String(status)); return true; })), new Promise(resolve => setTimeout(resolve, 50))])));
  for (const { stop } of gone) stop.abort();
  assert.deepEqual(new Set(await Promise.all(gone.map(({ sent }) => sent))), new Set(['AbortError']));
  await thaw();
  assert.equal((await first).status, 200);
  const statuses = (await Promise.all(more)).map(({ status }) => status);
  assert.deepEqual(new Set(statuses), new Set([200, 429]));
});

test('un PowerPoint modifiable et une version se préparent à part ; une étape masquée entre-temps retient le fichier', { timeout: 60_000 }, async t => {
  const f = await library(t);
  const id = await f.board('Présentation'), beside = await f.board('Voisin');
  const live = await f.join(f.owner, id), other = await f.join(f.reader, beside);
  const zone = { id: randomUUID(), type: 'frame', text: 'Réponse gardée', x: 0, y: 0, w: 400, h: 300 };
  await live.write(zone);
  await live.write({ ...note('gardée aussi'), type: 'text', x: 20, y: 20, frameParentId: zone.id });
  const outlined = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' }, path = `/api/boards/${id}`;
  const { draftScope, revision } = await f.call(f.owner, path);
  const { outline } = await f.call(f.owner, `${path}/presentation-outline`, 'GET', undefined, outlined);
  const added = await f.call(f.owner, `${path}/presentation-outline`, 'PATCH', { action: 'add', kind: 'frame', objectId: zone.id, observedRevision: revision, expectedVersion: outline.version, draftScope }, outlined);
  assert.equal(added.outline.steps.length, 1);
  const slides = () => f.ask(f.editor, `${path}/presentation-sequence/editable-export`, 'GET', undefined, { 'X-Canevif-Pptx-Text-Formats': '1' });
  const serves = async () => {
    for (let turn = 0; turn < 3; turn++) await other.write(note(`pendant ${turn}`));
    assert.equal((await fetch(`${f.app.url}/api/health`, { signal: AbortSignal.timeout(3000) })).status, 200);
  };
  assert.equal((await slides()).data.objects.length, 2);

  let thaw = await f.freeze('board_presentation_sequences');
  const file = slides();
  await f.held(1);
  await serves();
  // Comme un autre pod qui masque l’étape : hors du service, donc sans son garde d’écriture.
  await query(f.base, `SET session_replication_role = replica; UPDATE board_presentation_outlines SET steps = replace(jsonb_set(steps::jsonb, '{0,hidden}', 'true')::text, '": ', '":') WHERE board_id = '${id}'; SET session_replication_role = origin`);
  await thaw();
  const refused = await file;
  assert.deepEqual([refused.status, refused.data.code], [503, 'read_interrupted']);
  assert.ok(!JSON.stringify((await slides()).data).includes('gardée'));

  // Une version touche des tables communes : les autres écritures attendent encore, mais le service répond et se lit.
  thaw = await f.freeze('board_versions', 'SHARE');
  const saved = f.ask(f.owner, `${path}/versions`, 'POST', { name: 'Avant' });
  await f.held(1);
  for (let turn = 0; turn < 3; turn++) assert.equal((await fetch(`${f.app.url}/api/health`, { signal: AbortSignal.timeout(3000) })).status, 200);
  assert.equal((await f.call(f.reader, `/api/boards/${beside}`)).objects.length, 3);
  await thaw();
  assert.equal((await saved).status, 201);
  assert.equal((await f.call(f.owner, `${path}/versions`)).versions.length, 1);
});

test('une base neuve n’apprend pas qu’une table vide n’aura jamais de lignes', async t => {
  const f = await library(t);
  // Zéro ligne mesuré : PostgreSQL parcourrait toute la table à chaque objet du premier gros import.
  const empty = await query(f.base, "SELECT relname FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND reltuples = 0 AND pg_relation_size(oid) = 0");
  assert.deepEqual(empty, []);
});
