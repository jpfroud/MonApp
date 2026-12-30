/** `server/review-tables.mjs` sur une base de la 1.0.5 mise à jour : il liste des réglages de tableau à relire, et ne change rien. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { writeTableExtras } from '../../../server/table-extras.mjs';
import { visitorServer } from '../../support/visitor-guests.mjs';
import { serve } from './pod-servers.mjs';
import { folder, query, root, serviceBase } from './support.mjs';

const exec = promisify(execFile);
const origin = 'https://boards.example.test:8443';

test('les réglages de tableau venus d’un visiteur avant la mise à jour se listent, sans rien changer', { timeout: 120_000 }, async t => {
  const former = join(folder, `avant-${randomUUID()}`);
  await exec('git', ['worktree', 'add', '--detach', former, '1fe58579'], { cwd: root });
  t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
  await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  const base = await serviceBase(t, { migrated: false });
  await exec(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: former, env: process.env });
  const review = async (...options) => (await exec(process.execPath, ['server/review-tables.mjs', ...options], { cwd: root, env: { ...process.env, CANEVIF_DB: base.address(), NODE_NO_WARNINGS: '1' } })).stdout.trim().split('\n');
  await assert.rejects(review(), /n’est pas à jour|pas encore reçu/u);

  const server = await visitorServer(t, { launch: async () => {
    const { url, child } = await serve(t, base.address(), undefined, { code: former, CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1', CANEVIF_SECURE_COOKIES: '1' });
    return { url, async close() { child.kill('SIGKILL'); } };
  } });
  const owner = await server.account('Nour');
  const table = at => ({ id: randomUUID(), type: 'table', x: at * 500, y: 0, w: 320, h: 120, text: 'A\tB\n1\t2' });
  const [linked, styled, cleared, gone] = [0, 1, 2, 3].map(table);
  const boardId = await server.board(owner, 'Atelier', [linked, styled, cleared, gone]);
  const guest = await server.guest(await server.link(owner, boardId));
  const settings = writeTableExtras({ w: [[1, 0, 'x', [[0, 1, 0, null, 'https://exemple.test/']]]] });
  const fill = { x: 100 * 256 + 255, y: 0xffe08a };
  const write = async (id, points, seen = null) => {
    const answer = await guest.edit([{ kind: 'update', objectId: id, createdRevision: await guest.generation(id), expected: { points: seen }, patch: { points } }]);
    assert.ok(answer.status < 300, JSON.stringify(answer.data));
  };
  await write(linked.id, [fill, ...settings]);
  await write(styled.id, [fill]);
  await write(cleared.id, settings);
  await write(gone.id, settings);
  const member = await server.member(owner, boardId);
  await member.write(cleared.id, { points: [fill] });
  await member.write(gone.id, undefined, { kind: 'delete' });

  await base.manage('migrate');
  const state = () => query(base.name, 'SELECT id, payload, deleted FROM board_objects ORDER BY id');
  const before = await state();
  const [line, total, ...more] = await review();
  assert.match(line, new RegExp(`^${boardId}\t${linked.id}\t\\d{4}-\\d\\d-\\d\\dT[^\t]+\tinchangé\tavec un lien$`, 'u'));
  assert.deepEqual([total, more], ['Tableaux de cellules à relire : 1.', []]);
  assert.deepEqual(await state(), before);

  // L’ancienne version sert encore un moment après l’étape.
  await write(styled.id, [fill, ...settings], [fill]);
  assert.equal((await review()).length, 2);
  assert.equal((await review('--jusqu-a', new Date(Date.now() + 1000).toISOString())).at(-1), 'Tableaux de cellules à relire : 2.');
  await assert.rejects(review('--jusqu-a', 'hier'), /attend une date/u);
});
