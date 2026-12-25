/**
 * Une écriture et le retrait du droit qui la permettait, au même instant sur deux pods : l’une passe tout entière avant l’autre. Une vraie connexion
 * tient le retrait ouvert pendant que l’autre pod écrit, puis l’inverse.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { fork } from 'node:child_process';
import { describe, test } from 'node:test';
import pg from 'pg';
import { folder, query, serviceBase, until } from './support.mjs';

const options = { timeout: 60_000 };

async function pod(t, database, name) {
  const child = fork(new URL('./pod-process.mjs', import.meta.url), { env: { ...process.env, POD_DATABASE: database, POD_NAME: name, NODE_NO_WARNINGS: '1' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  const waiting = new Map();
  let rank = 0;
  let ready = false;
  child.on('message', message => { if (message.event) ready ||= message.event === 'ready'; else { waiting.get(message.rank)(message); waiting.delete(message.rank); } });
  await until(() => ready, 25_000);
  return { name, run: (action, ...args) => new Promise((resolve, reject) => {
    waiting.set(++rank, ({ value, error }) => error ? reject(Object.assign(new Error(error.message), error)) : resolve(value));
    child.send({ rank, name: action, args });
  }) };
}
async function scene(t) {
  const base = await serviceBase(t, { contracts: ['application-administration'] });
  const [a, b] = [await pod(t, base.address(), 'pod-a'), await pod(t, base.address(), 'pod-b')];
  const owner = await a.run('user');
  const { id: board } = await a.run('board', owner);
  assert.equal((await b.run('enter', board)).held, true);
  const sql = (text, values) => query(base.name, text, values);
  const { id: directory, organization } = await a.run('directory', owner);
  await sql('INSERT INTO scim_directories (id, organization_id) VALUES ($1, $2)', [directory, organization]);
  /** Une personne qui peut écrire, avec sa session. */
  async function person() {
    const id = await a.run('user');
    const sessionHash = randomBytes(32).toString('hex');
    const scope = randomUUID();
    await sql('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sessionHash, id, Date.now() + 3_600_000]);
    await sql("INSERT INTO session_metadata (token_hash, public_id, created_at, auth_method) VALUES ($1, $2, $3, 'password')", [sessionHash, randomBytes(16).toString('hex'), Date.now()]);
    await sql("INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'editor')", [board, id]);
    await sql('INSERT INTO board_draft_scopes (board_id, user_id, draft_scope) VALUES ($1, $2, $3)', [board, id, scope]);
    return { userId: id, sessionHash, scope };
  }
  const written = async ({ userId }) => Number((await sql('SELECT (SELECT count(*) FROM comments WHERE user_id = $1) + (SELECT count(*) FROM board_operations WHERE user_id = $1) + (SELECT count(*) FROM boards WHERE owner_id = $1) AS total', [userId]))[0].total);
  return { base, a, b, owner, board, directory, sql, person, written };
}
const removals = {
  'session fermée': ({ sessionHash }) => ['DELETE FROM sessions WHERE token_hash = $1', [sessionHash]],
  'compte suspendu': ({ userId }) => ['INSERT INTO application_account_suspensions (user_id, suspended_at) VALUES ($1, 1)', [userId]],
  'compte arrêté par l’annuaire': ({ userId }, _board, directory) => ["INSERT INTO scim_directory_users (user_id, directory_id, external_id, active, created_at, last_modified) VALUES ($1, $2, gen_random_uuid()::text, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')", [userId, directory]],
  'retiré du tableau': ({ userId }, board) => ['DELETE FROM board_members WHERE board_id = $2 AND user_id = $1', [userId, board]],
  'lecture seule': ({ userId }, board) => ["UPDATE board_members SET role = 'viewer' WHERE board_id = $2 AND user_id = $1", [userId, board]],
};
/** Ce que la personne demande : un commentaire par un poste, un geste groupé, et une écriture du fil principal hors de tout tableau. */
const writes = { commentaire: 'comment', geste: 'gesture', 'nouveau tableau': 'ownBoard' };

describe('courses entre un retrait et une écriture', { concurrency: 2 }, () => {
  test('retrait enregistré pendant que l’écriture attend : elle est refusée et ne laisse rien', options, async t => {
    const f = await scene(t);
    for (const [name, removal] of Object.entries(removals)) for (const [kind, action] of Object.entries(writes)) {
      if (['retiré du tableau', 'lecture seule'].includes(name) && (kind === 'nouveau tableau' || name === 'lecture seule' && kind === 'commentaire')) continue;
      const person = await f.person();
      if (kind === 'geste') await f.b.run(action, f.board, person); // Le post-it à déplacer.
      const before = await f.written(person);
      const client = new pg.Client({ host: folder, user: 'canevif', database: f.base.name });
      await client.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(1)');
        await client.query(...removal(person, f.board, f.directory));
        // Lu avant l’enregistrement, le droit paraît encore entier : seule la relecture sous les verrous le voit partir.
        const attempt = f.b.run(action, f.board, person).then(() => 'écrit', error => error);
        await until(async () => Number((await f.sql("SELECT count(*) AS total FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"))[0].total) > 0);
        await client.query('COMMIT');
        const refused = await attempt;
        assert.notEqual(refused, 'écrit', `${name}, ${kind}`);
        assert.ok(['unauthorized', 'forbidden', 'not_found', 'board_not_found'].includes(refused.code), `${name}, ${kind} : ${refused.code} ${refused.message}`);
      } finally { await client.end(); }
      assert.equal(await f.written(person), before, `${name}, ${kind}`);
    }
  });

  test('écriture en cours : le retrait attend sa fin, et rien ne passe après lui', options, async t => {
    const f = await scene(t);
    for (const [kind, action] of Object.entries(writes)) {
      const person = await f.person();
      const writing = f.b.run('repeat', action, f.board, person, 2500);
      await until(async () => await f.written(person) > 5, 5000).catch(async () => assert.fail(`${kind} : ${JSON.stringify(await writing)}`));
      await f.a.run('endSession', person.sessionHash);
      const after = await f.written(person);
      const { done, refused } = await writing;
      assert.equal(await f.written(person), after, `${kind} : écrit après le retrait`);
      assert.equal(done, after, 'une écriture confirmée existe, une écriture refusée non');
      assert.ok(refused.unauthorized > 0);
    }
  });

  test('une identité prouvée de nouveau s’annonce avec la fin de l’ancienne session ; une session fermée, non', options, async t => {
    const f = await scene(t);
    const [person, leaving] = [await f.person(), await f.person()];
    const issuer = 'https://identity.example.test/realm';
    await f.sql('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES ($1, $2, $3, $4)', [issuer, 'sujet-essai', person.userId, Date.now()]);
    await f.b.run('heard');
    assert.equal(await f.a.run('renewSession', person, randomBytes(32).toString('hex'), issuer, 'sujet-essai'), person.userId);
    const renewed = await until(async () => { const heard = await f.b.run('heard'); return heard.some(({ kind }) => kind === 'renewed') && heard; });
    const at = renewed.findIndex(({ kind }) => kind === 'renewed');
    assert.equal(renewed[at].detail, person.sessionHash);
    // Lues d’un trait : l’autre pod sait que la page revient avant de relire la session.
    assert.ok(renewed.some(({ kind, detail, at: time }) => kind === 'rights' && detail && Math.abs(time - renewed[at].at) < 5), JSON.stringify(renewed));
    await f.a.run('endSession', leaving.sessionHash);
    await until(async () => (await f.b.run('heard')).length > renewed.length);
    await pause(200);
    assert.equal((await f.b.run('heard')).filter(({ kind }) => kind === 'renewed').length, 1);
  });

  test('écritures et retraits sans relâche sur deux pods : aucun interblocage', options, async t => {
    const f = await scene(t);
    const people = await Promise.all(Array.from({ length: 6 }, () => f.person()));
    const [stirred, ...rest] = await Promise.all([
      f.a.run('stir', f.board, f.owner, people.slice(3).map(({ userId }) => userId), 3000),
      f.b.run('repeat', 'gesture', f.board, people[0], 3000), f.b.run('repeat', 'comment', f.board, people[3], 3000), f.a.run('repeat', 'ownBoard', f.board, people[1], 3000),
    ]);
    assert.ok(stirred > 10);
    assert.ok(rest[0].done > 10 && rest[2].done > 5, JSON.stringify(rest));
    for (const { refused } of rest) assert.deepEqual(Object.keys(refused).filter(code => !['not_found', 'board_not_found', 'forbidden'].includes(code)), []);
    await pause(700);
    assert.equal(Number((await f.sql('SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()'))[0].deadlocks), 0);
  });
});
