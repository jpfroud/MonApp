/**
 * Étape 0006 : l’index qui suit une personne partie dans l’historique des visiteurs. Il se construit pendant que deux pods de la version précédente
 * écrivent, sur une base déjà remplie ; ces versions redémarrent ensuite sur cette base sans aucune commande.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { folder, pod, query, root, serviceBase } from './support.mjs';

const exec = promisify(execFile);
const rows = Number(process.env.CANEVIF_TEST_HISTORY_ROWS ?? 60_000);
const tables = ['', ...Array.from({ length: 11 }, (_, index) => `_v${index + 2}`)].map(suffix => `board_visitor_note_history${suffix}`);

/** 60 liens de 20 personnes, dont 50 liens échus. Les clés étrangères se taisent le temps du remplissage, puis valent de nouveau. */
async function fill(name, board, owner) {
  const each = Math.ceil(rows / tables.length);
  await query(name, `SET session_replication_role = replica;
    INSERT INTO boards SELECT (jsonb_populate_record(b, jsonb_build_object('id', 'essai-' || n))).* FROM boards b, generate_series(1, 60) n WHERE b.id = '${board}';
    INSERT INTO board_visitor_links SELECT 'lien-' || n, 'essai-' || n, '${owner}', 'lien-' || n, 1, CASE WHEN n <= 50 THEN 2 ELSE 9000000000000 END FROM generate_series(1, 60) n;
    INSERT INTO board_visitor_sessions SELECT (jsonb_populate_record(NULL::board_visitor_sessions, jsonb_build_object(
      'token_hash', 's-' || n, 'link_id', 'lien-' || (n % 60 + 1), 'actor_id', 'acteur-' || n, 'name', 'Personne', 'created_at', 1, 'expires_at', 9000000000000))).* FROM generate_series(0, 1199) n;
    INSERT INTO board_visitor_contribution_authors SELECT 's-' || n, 'auteur-' || n FROM generate_series(0, 1199) n;
    ${tables.map(table => `INSERT INTO ${table} SELECT 'essai-' || (n % 60 + 1), 'auteur-' || (n % 1200), n, 'objet', 1, '{}', NULL, NULL, 0 FROM generate_series(1, ${each}) n;`).join('\n')}
    SET session_replication_role = origin; ANALYZE;`);
  return each * tables.length;
}

for (const [version, commit] of [['1.0.3', '46bd670c'], ['1.0.4', '314df6d0']]) {
  test(`${version} : l’index se pose pendant le service, puis cette version redémarre sans rien demander`, { timeout: 240_000 }, async t => {
    const former = join(folder, `avant-${randomUUID()}`);
    await exec('git', ['worktree', 'add', '--detach', former, commit], { cwd: root });
    t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
    await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
    const base = await serviceBase(t, { migrated: false });
    await exec(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: former, env: process.env });
    const a = await pod(t, base.address(), 'pod-a', { code: former });
    const b = await pod(t, base.address(), 'pod-b', { code: former });
    const user = await a.run('user');
    const { id, scope } = await a.run('board', user);
    await a.run('enter', id);
    const total = await fill(base.name, id, user.id ?? user);
    await assert.rejects(pod(t, base.address(), 'pod-neuf'), /migrate/u, 'sans l’étape, la nouvelle version le dit');

    const writing = a.run('hammer', id, user, scope, 6000);
    await pause(500);
    const started = performance.now();
    const { stdout } = await base.manage('migrate');
    t.diagnostic(`${total} lignes : étape et index posés en ${Math.round(performance.now() - started)} ms`);
    assert.match(stdout, /0006-historique-visiteurs/u);
    const { done, refused } = await writing;
    assert.ok(done > 20);
    assert.deepEqual(refused, {});
    assert.deepEqual([a, b].map(item => item.heard('lost')), [[], []], 'aucun pod n’a perdu son bail');
    const built = await query(base.name, "SELECT count(*)::int AS total FROM pg_index JOIN pg_class c ON c.oid = indexrelid WHERE relname LIKE 'board_visitor_note_history%_by_author' AND indisvalid");
    assert.equal(built[0].total, tables.length);

    const fresh = await pod(t, base.address(), 'pod-neuf');
    await b.run('close');
    const back = await pod(t, base.address(), 'pod-b', { code: former });
    assert.deepEqual((await Promise.all([a, fresh, back].map(item => item.run('state')))).map(({ alive }) => alive), [true, true, true]);

    if (process.env.SANS_INDEX) for (const table of tables) await query(base.name, `DROP INDEX ${table}_by_author`);
    const from = performance.now();
    await query(base.name, 'DELETE FROM board_visitor_links WHERE expires_at <= 2');
    const took = performance.now() - from;
    t.diagnostic(`50 liens échus effacés en ${Math.round(took)} ms`);
    const [{ left }] = await query(base.name, `SELECT count(*)::int AS left FROM ${tables[0]} WHERE author_id IN (SELECT 'auteur-' || n FROM generate_series(0, 1199) n WHERE n % 60 < 50)`);
    assert.equal(left, 0);
    // Sans l’index, chaque personne effacée relit les douze tables : plusieurs secondes.
    assert.ok(took < 2_000, `${Math.round(took)} ms`);
  });
}
