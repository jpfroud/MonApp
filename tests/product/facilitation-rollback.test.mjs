import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';
import { account, request, temporaryDatabase } from './support.mjs';

/**
 * Preuve de bascule et de retour face à une version antérieure exacte :
 *   git archive <version> server tests/support package.json | tar -x -C <dossier>
 *   MONAPP_FACILITATION_PREVIOUS=<dossier>/server/index.mjs node --test tests/product/facilitation-rollback.test.mjs
 */
const previous = process.env.MONAPP_FACILITATION_PREVIOUS;
const historical = { timeout: 60_000, skip: previous ? false : 'Set MONAPP_FACILITATION_PREVIOUS to the exact historical server/index.mjs' };
const release = path => new URL(path, pathToFileURL(previous));

const schemaOf = db => db.prepare('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY rowid').all();
const sheetOf = db => db.prepare("SELECT id, prompt, settings, closed_at FROM board_activities WHERE ordinal < 0").all();

async function startPrevious(dbPath, options) {
  const { createMonAppServer } = await import(release('./index.mjs').href);
  const app = createMonAppServer({ dbPath, authRateLimit: false, ...options });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}

async function start(factory, person, f, capabilities = ['workshopTools', 'workshopShapeTools']) {
  await f.restart(factory);
  return f.open(person, capabilities);
}

test('the previous release runs on the new data, then the roles come back', historical, async t => {
  const f = await boardWithRoles(t);
  const { owner, editor, facilitator, second, call } = f;
  const tools = async (actor, body, query = 'participantTools=1') => call(actor, `/workshop/tools?${query}`, body && 'PATCH', body);
  const roles = async () => Object.fromEntries((await call(owner)).data.members.map(member => [member.userId, Boolean(member.facilitator)]));
  const schema = schemaOf(f.db);

  for (const person of [facilitator, second]) assert.equal((await f.designate(person)).status, 200);
  const live = await f.open(facilitator);
  assert.equal((await tools(facilitator, { draftScope: live.scope, expectedVersion: 0, active: true, hidden: ['sticky', 'icons', 'import'] })).status, 200);
  assert.equal((await call(facilitator, '/workshop', 'POST', { action: 'timer-sound', sound: 'bell' })).status, 200);
  assert.equal((await call(facilitator, '/workshop', 'POST', { action: 'timer-start', durationSeconds: 600 })).status, 200);
  const locked = boardObject('rect');
  assert.equal((await live.write(creation(locked))).type, 'op');
  assert.equal((await call(second, '/membership', 'DELETE')).status, 200);
  await f.share(second, 'editor');
  assert.equal((await f.designate(second)).status, 200);
  const [sheet] = sheetOf(f.db);
  assert.ok(sheet.closed_at);

  // Retour : l’ancienne version ouvre le tableau, seul le propriétaire anime.
  let old = await start(startPrevious, facilitator, f);
  assert.deepEqual(schemaOf(f.db), schema, 'aucune des deux versions ne change le schéma');
  assert.equal(old.snapshot.board.role, 'editor');
  assert.equal(old.snapshot.objects.length, 1);
  assert.ok((await call(owner)).data.members.every(member => !Object.hasOwn(member, 'facilitator')));
  const inherited = (await tools(owner, undefined, 'shapeTools=1')).data.workshopTools;
  assert.deepEqual({ ...inherited, version: undefined }, { version: undefined, active: true, images: false, drawing: true, shapes: true });
  const legacy = { draftScope: old.scope, expectedVersion: inherited.version, active: false, images: true, drawing: true, shapes: true };
  assert.equal((await tools(facilitator, legacy, 'shapeTools=1')).status, 403);
  assert.equal((await old.write(creation(boardObject('image', { url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=' })))).code,
    'workshop_tool_restricted');
  assert.equal((await old.write(creation(boardObject('sticky', { text: 'Écrit après le retour' })))).type, 'op');
  const { data: workshop } = await call(owner, '/workshop');
  assert.equal(workshop.timer.durationSeconds, 600);
  assert.equal(Object.hasOwn(workshop.timer, 'sound'), false);
  const activities = await call(owner, '/activities');
  assert.equal(activities.status, 200);
  // Une version antérieure au vote sur les objets n’écarte pas la fiche : elle la montre, close et vide.
  assert.equal(JSON.stringify(activities.data).includes(sheet.id), !existsSync(release('./voting.mjs')));
  assert.deepEqual(sheetOf(f.db), [sheet], 'la fiche reste intacte');

  // Le droit retiré puis rendu par l’ancienne version ne redonne pas le rôle ; les autres le gardent.
  await f.revoke(facilitator);
  await f.share(facilitator, 'editor');
  await f.restart();
  assert.deepEqual(schemaOf(f.db), schema);
  assert.deepEqual(await roles(), { ...await roles(), [facilitator.id]: false, [second.id]: true });
  assert.deepEqual((await tools(owner)).data.workshopTools.hidden, ['sticky', 'icons', 'import']);
  const again = await f.open(second);
  assert.equal(again.snapshot.workshopTimer?.sound ?? (await call(second, '/workshop')).data.timer.sound, 'bell');
  const editing = await f.open(editor);
  assert.equal((await editing.write(creation(boardObject('sticky')))).code, 'workshop_tool_restricted');

  // Un réglage changé par l’ancienne version l’emporte au retour de la nouvelle.
  old = await start(startPrevious, owner, f);
  const { version } = (await tools(owner, undefined, 'shapeTools=1')).data.workshopTools;
  assert.equal((await tools(owner, { ...legacy, draftScope: old.scope, expectedVersion: version, active: true, drawing: false }, 'shapeTools=1')).status, 200);
  await f.restart();
  const settled = (await tools(owner)).data.workshopTools;
  assert.deepEqual([settled.active, settled.hidden], [true, ['drawing']]);
  assert.equal((await roles())[second.id], true);

  // Le propriétaire transmis par l’ancienne version : la désignation de l’ancien propriétaire tombe.
  await start(startPrevious, owner, f);
  assert.equal((await call(owner, '/ownership', 'POST', { userId: editor.id })).status, 200);
  await f.restart();
  const members = (await call(editor)).data.members;
  assert.deepEqual(members.filter(member => member.facilitator), []);
  assert.deepEqual(schemaOf(f.db), schema);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});

test('both releases relay on one database, in both directions', { ...historical, skip: historical.skip || process.platform !== 'linux' }, async t => {
  const database = await temporaryDatabase();
  const processes = [];
  t.after(async () => {
    try { for (const stop of processes.reverse()) await stop(); }
    finally { await database.close(); }
  });
  const files = join(dirname(database.path), 'page');
  await mkdir(join(files, 'assets'), { recursive: true });
  await writeFile(join(files, 'assets', 'index-AAAAAAAA.js'), 'export {};\n');
  await writeFile(join(files, 'index.html'), '<!doctype html><script type="module" src="/assets/index-AAAAAAAA.js"></script>\n');
  /** Lance une version pendant que l’autre sert encore : elle refuse de démarrer si le schéma diffère. */
  async function launch(worker) {
    const child = fork(worker, [database.path, files], { execArgv: [], env: { PATH: process.env.PATH }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const stopped = once(child, 'exit');
    processes.push(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      assert.equal((await stopped)[0], 0, 'arrêt propre');
    });
    const { port } = await Promise.race([once(child, 'message').then(([message]) => message),
      stopped.then(([code, signal]) => { throw new Error(`Démarrage refusé (${signal ?? code})`); })]);
    return `http://127.0.0.1:${port}`;
  }
  const current = new URL('../support/rolling-release-worker.mjs', import.meta.url);
  const former = release('../tests/support/rolling-release-worker.mjs');

  const { createStore } = await import(release('./store.mjs').href);
  createStore(database.path).close();
  const origin = await launch(former);
  const inspect = new DatabaseSync(database.path, { readOnly: true });
  t.after(() => inspect.close());
  const schema = schemaOf(inspect);
  const [owner, editor] = [await account(origin, 'Nour'), await account(origin, 'Luc')];
  const call = (person, path, method = 'GET', body) => request(origin, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id, Connection: 'close' } });
  const { data: { board } } = await call(owner, '/api/boards', 'POST', { name: 'Relais de recette' });
  const path = `/api/boards/${board.id}`;
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: editor.email, role: 'editor' })).status, 200);
  const designate = () => call(owner, `${path}/facilitators/${editor.id}`, 'PUT', { facilitator: true });
  assert.equal((await designate()).status, 404, 'l’ancienne version ne connaît pas ce rôle');

  await launch(current);
  assert.equal((await designate()).status, 200);
  assert.deepEqual(schemaOf(inspect), schema);
  await launch(former);
  assert.equal((await call(editor, path)).status, 200);
  assert.equal((await designate()).status, 404);
  await launch(current);
  assert.equal((await call(owner, path)).data.members.find(member => member.userId === editor.id).facilitator, true);
  assert.deepEqual(schemaOf(inspect), schema);
});
