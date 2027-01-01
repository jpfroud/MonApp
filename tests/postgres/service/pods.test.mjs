/**
 * Plusieurs pods sur la même base (server/pods.mjs) : de vrais processus, figés, coupés de la base ou tués. Un tableau n’est jamais à deux pods, et
 * celui qui l’a perdu n’y écrit plus, quoi qu’il croie.
 */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, rm, stat, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import pg from 'pg';
import { createBoardRequests } from '../../../server/board-requests.mjs';
import { createNewsReader } from '../../../server/pod-news.mjs';
import { leaseBeat, openPods, podSettings } from '../../../server/pods.mjs';
import { openDatabase } from '../../../server/database.mjs';
import { createStore } from '../../../server/store.mjs';
import { folder, pod, query, relay, root, serviceBase, until } from './support.mjs';

const options = { timeout: 90_000 };
const exec = promisify(execFile);

const objects = async (base, board) => Number((await query(base.name, 'SELECT count(*) AS total FROM board_objects WHERE board_id = $1', [board]))[0].total);
const holder = async (base, board) => (await query(base.name, 'SELECT p.name, l.number::text FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE l.subject = $1 AND p.expires > clock_timestamp()', [board]))[0];
/** Deux pods, une personne et un tableau tenu par le premier. */
async function pair(t, { first } = {}) {
  const base = await serviceBase(t);
  const a = await pod(t, base.address(first), 'pod-a');
  const b = await pod(t, base.address(), 'pod-b');
  const user = await a.run('user');
  const { id, scope } = await a.run('board', user);
  const entered = await a.run('enter', id);
  assert.equal(entered.held, true);
  return { base, a, b, user, id, scope, lease: entered.lease };
}

// Trois à la fois : chaque essai a sa base, et presque tout son temps se passe à attendre des échéances.
describe('pods', { concurrency: 3 }, () => {
test('un tableau n’est qu’à un pod ; rendu ou cédé, il change de numéro et l’ancien n’y écrit plus', options, async t => {
  const { base, a, b, user, id, scope, lease } = await pair(t);
  await a.run('scoped', id, user, scope);
  const refused = await b.run('enter', id);
  assert.deepEqual(refused, { held: false, owner: { name: 'pod-a', address: '127.0.0.1', port: 4174 } });
  await assert.rejects(b.run('scoped', id, user, scope), { code: 'board_lease_lost' });
  await assert.rejects(b.run('guarded', id, user, scope), { code: 'board_lease_lost' });
  assert.equal(await objects(base, id), 1);
  assert.deepEqual(await b.run('enter', randomUUID()), { held: false, unknown: true });

  assert.equal(await a.run('cede', id, 'pod-b'), true);
  await assert.rejects(a.run('scoped', id, user, scope), { code: 'board_lease_lost' });
  const given = await b.run('enter', id);
  assert.ok(given.held && BigInt(given.lease) > BigInt(lease), 'le numéro avance');
  await b.run('scoped', id, user, scope);
  await b.run('guarded', id, user, scope);
  assert.equal(await objects(base, id), 3);
  assert.equal(await b.run('cede', id, 'pod-absent'), false);
  assert.equal(await holder(base, id), undefined, 'personne ne l’a pris : il est libre');

  // Rendu quelques secondes après le dernier départ.
  assert.equal((await a.run('enter', id)).held, true);
  await a.run('leave', id);
  await until(async () => !await holder(base, id));
  const seats = await Promise.all([a, b].map(item => item.run('state')));
  assert.equal(seats.filter(({ tends }) => tends).length, 1, 'une seule tâche de fond');
  assert.notEqual(seats[0].seat, seats[1].seat);
});

test('un numéro périmé se refuse dans PostgreSQL, même quand le pod se croit encore maître', options, async t => {
  const base = await serviceBase(t);
  const pods = openPods(base.address(), { name: 'pod-a', address: '127.0.0.1', port: 4174 });
  // Ce pod ne regarde ni son échéance ni son bail : seul PostgreSQL protège.
  const believed = { number: pods.number(), lease: undefined };
  const store = createStore(base.address(), undefined, undefined, undefined, { fence: { seat: pods.seat, pod: () => believed.number, lease: () => believed.lease } });
  t.after(async () => { store.close(); await pods.close(); });
  const user = store.createUser('Mae', `${randomUUID()}@example.test`, 'x').id;
  const { id } = store.createBoard(user, 'Atelier');
  const { draftScope } = store.snapshot(id, user, { metadataOnly: true });
  const write = () => store.withinBoard(id, () => store.applyOperation(id, user, { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'Idée' } }, draftScope));
  await pods.enter(id);
  believed.lease = pods.lease(id);
  write();
  const set = (text, values) => query(base.name, text, values);
  for (const [change, code] of [
    ['UPDATE cv_leases SET number = nextval(\'cv_numbers\') WHERE subject <> \'service:tasks\'', 'board_lease_lost'],
    ['UPDATE cv_leases SET pod = 0 WHERE subject <> \'service:tasks\'', 'board_lease_lost'],
  ]) {
    await set(change);
    const before = await objects(base, id);
    assert.throws(write, { code });
    assert.equal(await objects(base, id), before);
    assert.equal(store.isDatabaseReady(), true, 'la connexion reste bonne');
    await set('UPDATE cv_leases SET pod = $1, number = $2 WHERE subject = $3', [believed.number, believed.lease, id]);
    write();
  }
  // Le vrai numéro, mais échu à l’horloge de PostgreSQL. Le bail se renouvelle seul : l’échéance passe dans la transaction même qui vérifie.
  await set(`CREATE FUNCTION echoir() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.expires := clock_timestamp() - interval '1 second'; RETURN NEW; END $$;
    CREATE TRIGGER echoir BEFORE UPDATE ON cv_pods FOR EACH ROW EXECUTE FUNCTION echoir(); UPDATE cv_pods SET expires = now()`);
  const count = await objects(base, id);
  assert.throws(write, { code: 'pod_lease_lost' });
  assert.throws(() => store.createUser('Lou', `${randomUUID()}@example.test`, 'x'), { code: 'pod_lease_lost' });
  assert.equal(await objects(base, id), count);
});

test('prendre attend la fin de l’écriture en cours, puis lit ce qu’elle a enregistré', options, async t => {
  const { base, a, b, user, id } = await pair(t);
  // L’écriture d’un pod qui vient de mourir, encore ouverte dans PostgreSQL.
  const writing = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  await writing.connect();
  await writing.query('BEGIN');
  await writing.query('SELECT pg_advisory_xact_lock_shared(1), pg_advisory_xact_lock(4, hashtext($1))', [id]);
  await query(base.name, "UPDATE cv_pods SET expires = clock_timestamp() WHERE name = 'pod-a'");
  a.child.kill('SIGKILL');
  let taken;
  const taking = until(async () => { const answer = await b.run('enter', id); return answer.held && answer; }).then(answer => { taken = answer; });
  await pause(2500);
  assert.equal(taken, undefined, 'pris pendant une écriture');
  await writing.query("UPDATE boards SET name = 'Dernier mot' WHERE id = $1", [id]);
  await writing.query('COMMIT');
  await writing.end();
  await taking;
  assert.ok(taken.lease);
  assert.equal(await b.run('name', id, user), 'Dernier mot');
});

test('pod figé : il perd tout, un autre reprend en quelques secondes, et le réveillé n’écrit plus', options, async t => {
  const { base, a, b, user, id, scope, lease } = await pair(t);
  const other = await b.run('board', user);
  await b.run('enter', other.id);
  const working = a.run('hammer', id, user, scope, 12_000);
  await pause(1000);
  a.child.kill('SIGSTOP');
  const frozen = performance.now();
  let slowest = 0;
  const taken = await until(async () => {
    const asked = performance.now();
    await b.run('scoped', other.id, user, other.scope);
    slowest = Math.max(slowest, performance.now() - asked);
    const answer = await b.run('enter', id);
    return answer.held && answer;
  }, 20_000);
  t.diagnostic(`reprise ${Math.round(performance.now() - frozen)} ms après le gel ; plus longue attente d’un autre tableau ${Math.round(slowest)} ms`);
  assert.ok(performance.now() - frozen < 9000);
  assert.ok(BigInt(taken.lease) > BigInt(lease));
  await b.run('scoped', id, user, scope);
  const before = await objects(base, id);
  a.child.kill('SIGCONT');
  const { done, refused } = await working;
  assert.ok(done > 0 && Object.values(refused).some(Boolean));
  assert.equal(await objects(base, id), before, 'rien ne s’est écrit après la reprise');
  assert.deepEqual(a.heard('lost'), [[id]]);
  assert.deepEqual((await holder(base, id)).name, 'pod-b');
  await until(async () => (await a.run('state')).alive);
  assert.equal((await a.run('enter', id)).owner.name, 'pod-b');
  assert.ok(a.events.some(({ event }) => event === 'missed'), 'ce qu’il gardait en mémoire est à relire');
});

test('pod isolé de la base : il se tait avant la fin de son bail, un autre reprend ; revenu, il repart de rien', options, async t => {
  const link = await relay(t);
  const { base, a, b, user, id, scope } = await pair(t, { first: link.directory });
  await a.run('scoped', id, user, scope);
  await link.cut();
  const cut = performance.now();
  await until(() => a.heard('lost').length, 8000);
  assert.ok(performance.now() - cut < 5500);
  const silent = await a.run('state');
  assert.equal(silent.alive, false);
  assert.equal(silent.tends, false);
  await until(async () => (await b.run('enter', id)).held, 12_000);
  await until(async () => (await b.run('state')).tends);
  await assert.rejects(a.run('scoped', id, user, scope));
  await link.restore();
  await until(async () => (await a.run('state')).alive);
  await assert.rejects(a.run('scoped', id, user, scope), { code: 'board_lease_lost' });
  assert.equal(await objects(base, id), 1);
});

test('pod tué en pleine écriture : aucun tableau à deux pods, aucune écriture confirmée perdue', options, async t => {
  const { base, a, b, user, id, scope } = await pair(t);
  for (let turn = 0; turn < 20; turn++) await a.run('scoped', id, user, scope);
  void a.run('hammer', id, user, scope, 20_000);
  await pause(300);
  a.child.kill('SIGKILL');
  await until(async () => (await b.run('enter', id)).held, 12_000);
  assert.ok(a.heard('written').length > 0);
  assert.ok(await objects(base, id) >= 20 + a.heard('written').length, 'écriture confirmée perdue');
  // Le même nom revient, comme un conteneur relancé dans son pod : il entre sous un autre numéro.
  const again = await pod(t, base.address(), 'pod-a');
  assert.equal((await again.run('enter', id)).owner.name, 'pod-b');
});

test('un arrêt propre rend tout aussitôt', options, async t => {
  const { base, a, b, id } = await pair(t);
  await a.run('close');
  assert.deepEqual(await query(base.name, 'SELECT name FROM cv_pods'), [{ name: 'pod-b' }]);
  const asked = performance.now();
  assert.equal((await b.run('enter', id)).held, true);
  assert.ok(performance.now() - asked < 1000);
});

test('PostgreSQL injoignable pour tous : aucun pod ne se croit maître ; au retour, un seul reprend et tout ce qui fut confirmé est là', options, async t => {
  const link = await relay(t);
  const base = await serviceBase(t);
  const [a, b] = await Promise.all(['pod-a', 'pod-b'].map(name => pod(t, base.address(link.directory), name)));
  const user = await a.run('user');
  const { id, scope } = await a.run('board', user);
  const { lease } = await a.run('enter', id);
  const { done } = await a.run('hammer', id, user, scope, 500);
  assert.ok(done > 0);
  await link.cut();
  await until(async () => (await Promise.all([a, b].map(item => item.run('state')))).every(({ alive, tends, boards }) => !alive && !tends && !boards.length));
  await until(() => a.heard('lost').length);
  assert.deepEqual(a.heard('lost'), [[id]]);
  await link.restore();
  await until(async () => (await Promise.all([a, b].map(item => item.run('state')))).every(({ alive }) => alive));
  const answers = await Promise.all([a.run('enter', id), b.run('enter', id)]);
  assert.equal(answers.filter(({ held }) => held).length, 1);
  const [taken, writer] = answers[0].held ? [answers[0], a] : [answers[1], b];
  assert.ok(BigInt(taken.lease) > BigInt(lease));
  // Le stockage peut encore découvrir sa liaison coupée : comme une page, redemander.
  await until(() => writer.run('scoped', id, user, scope).catch(error => { if (error.code !== 'database_link_lost') throw error; }));
  assert.ok(await objects(base, id) > done, 'écriture confirmée perdue');
  await until(async () => (await Promise.all([a, b].map(item => item.run('state')))).filter(({ tends }) => tends).length === 1);
});

test('deux pods qui se disputent un tableau, coupures comprises : les numéros ne se croisent jamais', options, async t => {
  const link = await relay(t);
  const { base, a, b, user, id, scope } = await pair(t, { first: link.directory });
  // Témoin dans PostgreSQL : chaque écriture note le bail en vigueur ; deux pods à la fois se verraient à un numéro qui recule.
  await query(base.name, `CREATE TABLE temoin (rank bigserial, own boolean, pod bigint, number bigint); GRANT ALL ON temoin, temoin_rank_seq TO service_canevif;
    CREATE FUNCTION temoin() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO temoin (own, pod, number) SELECT p.name = NEW.payload::json->>'text', l.pod, l.number FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE l.subject = NEW.board_id; RETURN NEW; END $$;
    CREATE TRIGGER temoin AFTER INSERT ON board_objects FOR EACH ROW EXECUTE FUNCTION temoin()`);
  const end = performance.now() + 15_000;
  const turns = []; // Ce que chaque pod a fait, et quand : dit en cas d’échec.
  const began = performance.now();
  const play = async item => {
    let done = 0;
    while (performance.now() < end) {
      const answer = await item.run('enter', id);
      const entered = Math.round(performance.now() - began);
      if (answer.held) { const { done: count, refused } = await item.run('hammer', id, user, scope, 400); done += count; turns.push([item === a ? 'a' : 'b', entered, Math.round(performance.now() - began), answer.lease, count, refused]); await item.run('leave', id); await item.run('cede', id, item === a ? 'pod-b' : 'pod-a').catch(() => {}); }
      await pause(50);
    }
    return done;
  };
  const cutting = (async () => { await pause(3000); await link.cut(); await pause(6000); await link.restore(); })();
  const [first, second] = await Promise.all([play(a), play(b), cutting]);
  assert.ok(first > 0 && second > 0, JSON.stringify(turns));
  const seen = await query(base.name, 'SELECT own, pod::text, number::text FROM temoin ORDER BY rank');
  assert.ok(seen.length >= first + second, 'toute écriture confirmée est là');
  assert.ok(seen.every(({ own }) => own), 'écrit par un pod qui ne tenait pas le tableau');
  assert.ok(new Set(seen.map(({ number }) => number)).size > 4, JSON.stringify(turns));
  for (const [index, { number, pod: writer }] of seen.entries()) if (index) {
    assert.ok(BigInt(number) >= BigInt(seen[index - 1].number));
    if (number === seen[index - 1].number) assert.equal(writer, seen[index - 1].pod);
  }
  t.diagnostic(`${seen.length} écritures sous ${new Set(seen.map(({ number }) => number)).size} baux`);
});

test('un pod qui entre n’efface pas un bail repris au même instant à un pod mort', options, async t => {
  const base = await serviceBase(t);
  await query(base.name, "INSERT INTO cv_pods VALUES (900, 'p1', 1, 'x', 1, now() - interval '1 second'), (901, 'p2', 2, 'x', 1, now() + interval '1 hour')");
  await query(base.name, "INSERT INTO cv_leases VALUES ('service:essai', 900, 900)");
  const taking = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  await taking.connect();
  await taking.query('BEGIN');
  assert.equal((await taking.query("SELECT holder::text FROM cv_take('service:essai', 901)")).rows[0].holder, '901');
  const entering = query(base.name, "SELECT * FROM cv_enroll('p3', 'x', 1, 5000)");
  await pause(500);
  await taking.query('COMMIT');
  await taking.end();
  assert.equal((await entering).length, 1);
  assert.deepEqual(await query(base.name, 'SELECT pod::text FROM cv_leases'), [{ pod: '901' }]);
});

test('vingt pods entrent ensemble quand la limite le permet ; seize sans réglage, et jamais plus de soixante-quatre', { timeout: 120_000 }, async t => {
  const base = await serviceBase(t);
  const pods = [];
  // Quatre à la fois : vingt processus qui démarrent ensemble étoufferaient les essais voisins.
  const enter = async first => pods.push(...await Promise.all([0, 1, 2, 3].map(rank => pod(t, base.address(), `pod-${first + rank}`, { POD_MOST: '20' }))));
  // Le journal de PostgreSQL, pour les liaisons de cette base : ses compteurs, eux, se rangent avec jusqu’à dix secondes de retard, et comptent alors l’ouverture des pods.
  await query('postgres', `ALTER DATABASE ${base.name} SET log_statement = 'all'`);
  const journal = join(folder, 'journal');
  /**
   * Quand personne ne fait rien, en dix secondes : renouvellements de bail par seconde et par pod, et demandes par renouvellement. Une machine
   * chargée espace les renouvellements ; elle ne change pas ce que chacun demande.
   */
  const idle = async () => {
    await pause(3000);
    const [from, since] = [(await stat(journal)).size, performance.now()];
    await pause(10_000);
    const seconds = (performance.now() - since) / 1000;
    const ours = new Set((await query('postgres', 'SELECT pid::text FROM pg_stat_activity WHERE datname = $1', [base.name])).map(({ pid }) => pid));
    const said = (await readFile(journal)).subarray(from).toString().split('\n').filter(line => ours.has(/ \[(\d+)\] LOG: {2}(?:statement|execute [^:]+): /u.exec(line)?.[1]));
    const beats = said.filter(line => line.includes('UPDATE cv_pods SET expires')).length;
    return { pace: beats / seconds / pods.length, asked: said.length / beats };
  };
  await enter(0);
  const few = await idle();
  for (let first = 4; first < 20; first += 4) await enter(first);
  const states = await Promise.all(pods.map(item => item.run('state')));
  assert.deepEqual(states.map(({ seat }) => seat).toSorted((a, b) => a - b), Array.from({ length: 20 }, (_, index) => index + 1));
  assert.equal(states.filter(({ tends }) => tends).length, 1);
  await assert.rejects(pod(t, base.address(), 'pod-de-trop', { POD_MOST: '20' }), /20 pods already use this database.*CANEVIF_PODS_MAX/u);
  await assert.rejects(pod(t, base.address(), 'pod-sans-reglage'), /16 pods already use this database/u);
  // Le dernier écrit et se compte à sa place, au-delà de ce que le schéma admettait avant.
  const last = pods[states.findIndex(({ seat }) => seat === 20)];
  const user = await last.run('user');
  const { id, scope } = await last.run('board', user);
  assert.equal((await last.run('enter', id)).held, true);
  await last.run('scoped', id, user, scope);
  assert.ok(Number((await query(base.name, 'SELECT sum(writes) AS total FROM cv_meta WHERE slot BETWEEN 320 AND 335'))[0].total) > 0);
  const crowded = await idle();
  t.diagnostic(['à quatre', few, 'à vingt', crowded].map(part => typeof part === 'string' ? part : `${part.pace.toFixed(2)} renouvellements par seconde et par pod, ${part.asked.toFixed(2)} demandes chacun`).join(' · '));
  // Jamais plus souvent que prévu, à quatre comme à vingt : le nombre de demandes est donc borné, quelle que soit la machine.
  for (const { pace } of [few, crowded]) assert.ok(pace > 0 && pace < 1.1 * 1000 / leaseBeat, `${pace} renouvellements par seconde`);
  assert.ok(crowded.asked < few.asked * 1.3, 'un pod de plus ne fait pas travailler les autres');
  // La version précédente entre encore par sa propre porte, dans les seize premières places seulement.
  assert.deepEqual(await query(base.name, "SELECT given, place FROM cv_enroll('avant', 'x', 1, 5000)"), [{ given: null, place: null }]);
  await query(base.name, "INSERT INTO cv_pods SELECT 9000 + s, 'plein-' || s, s, 'x', 1, now() + interval '1 hour' FROM generate_series(21, 64) s");
  assert.deepEqual(await query(base.name, "SELECT given, place FROM cv_enter('de-trop', 'x', 1, 5000, 99)"), [{ given: null, place: null }]);
});

test('la limite s’élargit pendant que des pods de la version précédente servent ; ils se renouvellent, reviennent, et les deux versions entrent', { timeout: 120_000 }, async t => {
  const former = join(folder, `avant-${randomUUID()}`);
  await exec('git', ['worktree', 'add', '--detach', former, 'c103f508'], { cwd: root });
  t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
  await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  const base = await serviceBase(t, { migrated: false });
  await exec(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: former, env: process.env });
  const a = await pod(t, base.address(), 'pod-a', { code: former });
  const b = await pod(t, base.address(), 'pod-b', { code: former });
  await assert.rejects(pod(t, base.address(), 'pod-neuf'), /migrate/u, 'sans l’étape, la nouvelle version le dit');
  const user = await a.run('user');
  const { id, scope } = await a.run('board', user);
  await a.run('enter', id);
  const writing = a.run('hammer', id, user, scope, 6000);
  await pause(500);
  const { stdout } = await base.manage('migrate');
  assert.match(stdout, /0005-places/u);
  const { done, refused } = await writing;
  assert.ok(done > 20);
  assert.deepEqual(refused, {});
  assert.equal(await objects(base, id), done);
  assert.deepEqual([a, b].map(item => item.heard('lost')), [[], []], 'aucun pod n’a perdu son bail');
  const fresh = await pod(t, base.address(), 'pod-neuf');
  // L’ancienne version redémarre sur la base élargie.
  await b.run('close');
  const back = await pod(t, base.address(), 'pod-b', { code: former });
  assert.deepEqual((await Promise.all([a, fresh, back].map(item => item.run('state')))).map(({ alive, seat }) => [alive, seat]), [[true, 1], [true, 3], [true, 2]]);
});

test('point de reprise, lecture devenue écriture, transaction figée : le bail se vérifie à chaque fois', options, async t => {
  const base = await serviceBase(t);
  await query(base.name, "INSERT INTO cv_pods VALUES (900, 'p1', 1, 'x', 1, now() + interval '1 hour'); INSERT INTO cv_leases VALUES ('b', 900, 901)");
  const fence = { seat: 1, pod: () => '900', lease: () => '901' };
  const db = openDatabase(base.address(), { serves: true, fence });
  t.after(() => db.close());
  const change = number => query(base.name, 'UPDATE cv_leases SET number = $1', [number]);
  const write = () => db.prepare('UPDATE boards SET revision = revision WHERE id = ?').run('b');
  const fenced = async () => Number((await query(base.name, 'SELECT coalesce(sum(writes), 0) AS total FROM cv_meta WHERE slot BETWEEN 16 AND 31'))[0].total);
  for (const grouped of [true, false]) {
    const play = work => grouped ? db.transact(work, 'DEFERRED') : (() => { db.exec('BEGIN'); try { work(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; } })();
    const before = await fenced();
    // Le compteur part avec les verrous et le contrôle : le retour annule le premier, l’écriture suivante en exige un autre.
    db.withinBoard('b', () => play(() => { db.exec('SAVEPOINT s'); write(); db.exec('ROLLBACK TO s'); write(); }));
    assert.equal(await fenced(), before + 1, `groupé : ${grouped}`);
    // Une annonce annulée par un point de reprise ne part pas.
    db.withinBoard('b', () => play(() => { write(); db.exec('SAVEPOINT s'); db.tellPods('essai', 'annulee'); db.exec('ROLLBACK TO s'); db.tellPods('essai', 'gardee'); }));
    assert.deepEqual(await query(base.name, 'DELETE FROM cv_news RETURNING subject'), [{ subject: 'gardee' }]);
    assert.throws(() => play(() => { write(); db.tellPods('essai', 'x'.repeat(201)); }), RangeError);
    await change(902);
    assert.throws(() => db.withinBoard('b', () => play(write)), { code: 'board_lease_lost' });
    await change(901);
    db.withinBoard('b', () => play(write));
  }
  // Revenu sous un autre siège, sans que sa liaison se soit rouverte : il compte à sa nouvelle place.
  const kept = await fenced();
  fence.seat = 2;
  db.withinBoard('b', write);
  assert.equal(await fenced(), kept);
  assert.equal(Number((await query(base.name, 'SELECT sum(writes) AS total FROM cv_meta WHERE slot BETWEEN 32 AND 47'))[0].total), 1);
  // Une lecture à instantané fixe, commencée avant le changement de bail, ne le prend jamais pour l’ancien.
  const reading = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  await reading.connect();
  await reading.query('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT 1 FROM cv_leases');
  await change(902);
  await assert.rejects(reading.query("SELECT cv_fenced(900, 'b', 901)"), { code: '40001' });
  await reading.query('ROLLBACK');
  // Une transaction qui a passé le contrôle puis se tait est coupée en deux secondes, avec ses verrous.
  await reading.query("BEGIN; SELECT cv_fenced(900, 'b', 902)");
  const cut = new Promise(resolve => reading.on('error', resolve));
  const asked = performance.now();
  await cut;
  assert.ok(performance.now() - asked < 3500);
});

test('aucune annonce ne se perd derrière une transaction lente, même après des milliers d’autres', options, async t => {
  const base = await serviceBase(t);
  const clients = await Promise.all([0, 1].map(async () => { const client = new pg.Client({ host: folder, user: 'canevif', database: base.name }); await client.connect(); return client; }));
  const [slow, reading] = clients;
  const reader = createNewsReader();
  const read = async () => { const all = []; for (;;) { const { news, missed, more } = await reader.read(async (...asked) => (await reading.query(...asked)).rows, 1); assert.equal(missed, false); all.push(...news.map(({ subject }) => subject)); if (!more) return all; } };
  const tell = 'INSERT INTO cv_news (pod, kind, subject) VALUES ($1, \'essai\', $2)';
  await query(base.name, tell, [2, 'avant']);
  assert.deepEqual(await read(), []);
  await slow.query('BEGIN');
  await slow.query(tell, [2, 'lente']);
  await query(base.name, "INSERT INTO cv_news (pod, kind, subject) SELECT 2, 'essai', n::text FROM generate_series(1, 4500) n");
  assert.equal(new Set(await read()).size, 4500);
  await query(base.name, tell, [1, 'la sienne']);
  assert.deepEqual(await read(), []);
  await slow.query('COMMIT');
  assert.deepEqual(await read(), ['lente']);
  assert.deepEqual(await read(), []);
  await Promise.all(clients.map(client => client.end()));
});

test('bail perdu pendant que la base est muette : chaque demande reçoit sa réponse, et personne ne perd ses places', async () => {
  let code = 'board_lease_lost';
  let reaches = () => { throw new Error('base muette'); };
  const desks = { parallel: true, run: (_board, _work, _input, done) => setImmediate(done, Object.assign(new Error('perdu'), { code })) };
  const requests = createBoardRequests({ desks, lead() {}, reaches: (...asked) => reaches(...asked) });
  const member = { userId: 'mae' };
  const both = () => Promise.allSettled(Array.from({ length: 20 }, (_, index) => index % 2 ? requests.write('b', 'comment', member, []) : requests.vote('b', { member })));
  for (let turn = 0; turn < 4; turn++) for (const { reason } of await both()) assert.equal(reason.code, 'board_lease_lost');
  reaches = () => false;
  for (const { reason } of await both()) assert.equal(reason.code, 'board_not_found');
  code = 'pod_lease_lost';
  for (const { reason } of await both()) assert.equal(reason.code, 'pod_lease_lost');
});

test('fil principal bloqué : son tableau et les tâches passent à un autre, et il n’écrit plus au réveil', options, async t => {
  const base = await serviceBase(t);
  const a = await pod(t, base.address(), 'pod-a', { POD_SILENCE: '3000' });
  const user = await a.run('user');
  const { id, scope } = await a.run('board', user);
  await a.run('enter', id);
  await until(async () => (await a.run('state')).tends);
  const b = await pod(t, base.address(), 'pod-b');
  const blocked = a.run('block', 14_000).then(() => a.run('scoped', id, user, scope));
  await Promise.all([assert.rejects(blocked, { code: /_lease_lost$/u }), (async () => {
    await until(async () => (await b.run('enter', id)).held, 12_000);
    await until(async () => (await b.run('state')).tends, 12_000);
  })()]);
  await b.run('scoped', id, user, scope);
});

test('la tâche de fond ne se prend ni ne se rend comme un tableau ; des doutes en rafale ne chargent pas le bail', options, async t => {
  const { base, a, b, id } = await pair(t);
  await until(async () => (await a.run('state')).tends);
  for (const item of [a, b]) assert.deepEqual(await item.run('enter', 'service:tasks'), { held: false, unknown: true });
  assert.equal(await a.run('cede', 'service:tasks', 'pod-b'), false);
  await a.run('touch', 'service:tasks');
  await query(base.name, `CREATE TABLE battements (at timestamptz DEFAULT clock_timestamp()); GRANT ALL ON battements TO service_canevif;
    CREATE FUNCTION battement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.name = 'pod-a' THEN INSERT INTO battements DEFAULT VALUES; END IF; RETURN NEW; END $$;
    CREATE TRIGGER battement AFTER UPDATE ON cv_pods FOR EACH ROW EXECUTE FUNCTION battement()`);
  for (let time = 0; time < 30; time++) { await a.run('doubt', 500); await pause(100); }
  const [{ total }] = await query(base.name, 'SELECT count(*)::integer AS total FROM battements');
  assert.ok(total >= 4 && total <= 12, `${total} renouvellements`);
  assert.deepEqual(a.heard('lost'), []);
  assert.equal((await a.run('state')).tends, true);
  assert.equal((await a.run('enter', id)).held, true);
});

test('quatre tableaux retenus et cent mille annonces périmées ne retardent ni un cinquième tableau ni le bail', options, async t => {
  const base = await serviceBase(t);
  // Posées avant l’entrée des pods : le premier ménage, cinq secondes après, les trouve.
  await query(base.name, "INSERT INTO cv_news (pod, kind, at) SELECT 0, 'essai', now() - interval '1 hour' FROM generate_series(1, 100000)");
  const [a, b] = [await pod(t, base.address(), 'pod-a'), await pod(t, base.address(), 'pod-b')];
  const user = await a.run('user');
  await until(async () => (await a.run('state')).tends);
  const boards = [];
  for (let index = 0; index < 5; index++) boards.push((await a.run('board', user)).id);
  const holding = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  await holding.connect();
  await holding.query('BEGIN');
  for (const board of boards.slice(0, 4)) await holding.query('SELECT pg_advisory_xact_lock(4, hashtext($1))', [board]);
  const waiting = boards.slice(0, 4).map(board => b.run('enter', board));
  await pause(200);
  const asked = performance.now();
  assert.equal((await b.run('enter', boards[4])).held, true);
  t.diagnostic(`cinquième tableau pris en ${Math.round(performance.now() - asked)} ms`);
  assert.ok(performance.now() - asked < 2500);
  await holding.query('COMMIT');
  await holding.end();
  assert.ok((await Promise.all(waiting)).every(({ held }) => held));
  await until(async () => (await query(base.name, "SELECT count(*)::integer AS total FROM cv_news WHERE at < now() - interval '10 minutes'"))[0].total === 0, 40_000);
  for (const item of [a, b]) assert.deepEqual(item.heard('lost'), []);
});

test('réglages contraires du compte sans effet ; un compte qui pourrait faire reculer les numéros est refusé', options, async t => {
  const base = await serviceBase(t);
  await query(base.name, `ALTER ROLE service_canevif IN DATABASE ${base.name} SET default_transaction_isolation = 'serializable'; ALTER ROLE service_canevif IN DATABASE ${base.name} SET standard_conforming_strings = off`);
  const a = await pod(t, base.address(), 'pod-a');
  const user = await a.run('user');
  const { id, scope } = await a.run('board', user);
  await a.run('enter', id);
  await a.run('scoped', id, user, scope);
  assert.deepEqual(await a.run('settings'), ['read committed', 'on']);
  await a.run('close');
  await query(base.name, 'GRANT UPDATE ON SEQUENCE cv_numbers TO service_canevif');
  await assert.rejects(pod(t, base.address(), 'pod-a'), /postgres_account_too_powerful/u);
});

test('une annonce arrive aussitôt, sinon en deux secondes ; annulée avec son changement, elle n’existe pas', options, async t => {
  const link = await relay(t);
  const base = await serviceBase(t);
  const [a, b] = [await pod(t, base.address(), 'pod-a'), await pod(t, base.address(link.directory), 'pod-b')];
  const asked = performance.now();
  await a.run('tell', 'compte-1', 'suspendu');
  await until(() => b.heard('news').length);
  t.diagnostic(`annonce lue en ${Math.round(performance.now() - asked)} ms`);
  assert.deepEqual(b.heard('news'), [{ subject: 'compte-1', detail: 'suspendu' }]);
  assert.deepEqual(a.heard('news'), [], 'un pod ne reçoit pas les siennes');
  // Sans signal : écrite directement dans la base, comme si le NOTIFY s’était perdu.
  await query(base.name, "INSERT INTO cv_news (pod, kind, subject) VALUES (0, 'essai', 'perdue')");
  await until(() => b.heard('news').length === 2 && a.heard('news').length === 1, 3000);
  // Une transaction commencée avant une autre et enregistrée après elle n’est pas sautée.
  const slow = query(base.name, "INSERT INTO cv_news (pod, kind, subject) SELECT 0, 'essai', 'lente' FROM pg_sleep(3)");
  await pause(200);
  await a.run('tell', 'rapide');
  await slow;
  await until(() => b.heard('news').some(({ subject }) => subject === 'lente'), 4000);
  // Pendant une courte coupure.
  await link.cut();
  await a.run('tell', 'pendant');
  await link.restore();
  await until(() => b.heard('news').some(({ subject }) => subject === 'pendant') || b.events.some(({ event }) => event === 'missed'));
  const subjects = b.heard('news').map(({ subject }) => subject);
  assert.equal(new Set(subjects).size, subjects.length, 'aucune en double');

  const pods = openPods(base.address(), { name: 'pod-c', address: '127.0.0.1', port: 4174 });
  const store = createStore(base.address(), undefined, undefined, undefined, { fence: pods.fence });
  t.after(async () => { store.close(); await pods.close(); });
  store.readTogether('essai', [], () => store.tellPods('essai', 'lecture'));
  assert.equal((await query(base.name, "SELECT 1 FROM cv_news WHERE subject = 'lecture'")).length, 1, 'même sans écriture');
  assert.throws(() => store.readTogether('essai', [], () => { store.tellPods('essai', 'annulee'); throw new Error('non'); }), /non/u);
  assert.equal((await query(base.name, "SELECT 1 FROM cv_news WHERE subject = 'annulee'")).length, 0);
});

test('un Canevif seul et des pods ne servent jamais ensemble ; la version précédente sert encore la base', { timeout: 120_000 }, async t => {
  const base = await serviceBase(t);
  const a = await pod(t, base.address(), 'pod-a');
  // Dans son propre processus : `openPods` attend 15 s sans rendre la main, ce qui figerait les essais voisins.
  await assert.rejects(pod(t, base.address(), 'pod-a'), /pod_name_taken/u);
  await assert.rejects(base.manage('repair'), /Canevif is using this database/u);
  await assert.rejects(base.manage('migrate', '--contract', 'visitor-options'), /can only be installed while the service is stopped/u);
  const former = join(folder, `avant-${randomUUID()}`);
  await exec('git', ['worktree', 'add', '--detach', former, 'c44e148f'], { cwd: root });
  t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
  await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  const script = `import { randomUUID } from 'node:crypto'; import { createStore } from './server/store.mjs'; const s = createStore(process.env.BASE); const u = s.createUser('Nour', randomUUID() + '@example.test', 'x'); const b = s.createBoard(u.id, 'Avant'); console.log(s.snapshot(b.id, u.id).board.name); s.close();`;
  const play = async cwd => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { cwd, env: { ...process.env, BASE: base.address() } });
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { said += text; });
    const [status] = await once(child, 'exit');
    return { status, said };
  };
  const [now, before] = await Promise.all([play(root), play(former)]);
  for (const { status, said } of [now, before]) { assert.notEqual(status, 0); assert.match(said, /Another Canevif already uses|Un autre Canevif sert déjà/u); } // L’autre version parle encore français.
  await a.run('close');
  assert.deepEqual(await play(former), { status: 0, said: 'Avant\n' });
  assert.deepEqual(await play(root), { status: 0, said: 'Avant\n' });
  assert.ok((await (await pod(t, base.address(), 'pod-a')).run('state')).alive);
});

test('sans réglage un seul pod sert ; avec, chaque pod dit son nom, son adresse et son port', () => {
  const full = { NODE_ENV: 'production', CANEVIF_POD_PORT: '4174', CANEVIF_POD_NAME: 'canevif-0', CANEVIF_POD_IP: '10.0.0.7' };
  for (const alone of [{}, { CANEVIF_POD_PORT: '' }, { ...full, CANEVIF_POD_PORT: undefined }]) assert.equal(podSettings(alone), undefined);
  assert.deepEqual(podSettings(full), { most: 16, name: 'canevif-0', address: '10.0.0.7', port: 4174 });
  assert.equal(podSettings({ ...full, CANEVIF_PODS_MAX: '64' }).most, 64);
  for (const change of [{ CANEVIF_POD_PORT: '80' }, { CANEVIF_POD_PORT: '4173' }, { CANEVIF_POD_PORT: 'x' }, { CANEVIF_POD_NAME: '' }, { CANEVIF_POD_NAME: 'A b' }, { CANEVIF_POD_IP: 'canevif' }, { CANEVIF_POD_IP: '0.0.0.0' }, { CANEVIF_POD_IP: '::' }, { CANEVIF_PODS_MAX: '65' }, { CANEVIF_PODS_MAX: '1' }, { CANEVIF_PODS_MAX: 'dix' }]) {
    assert.throws(() => podSettings({ ...full, ...change }), { code: 'pods_refused' }, JSON.stringify(change));
  }
});
});
