import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { account, connectBoard, outsideRoom, request, startServer, temporaryDatabase } from './support.mjs';

const amounts = Array.from({ length: 25 }, (_, index) => 1_000 + index * 137);
const levels = ['bas', 'moyen', 'haut'].map((id, index) => ({ id, name: id, color: ['teal', 'blue', 'red'][index], description: '', guidelineUrl: null, restrictReplication: index === 2 }));

/** Ce qu’une administration apprend d’un tableau qu’elle n’ouvre pas, selon le montant qui y est écrit ; `text` : null pour un tableau vide. */
async function answers(t, app, database, text) {
  const [admin, editor] = await Promise.all([account(app.url, 'Direction'), account(app.url, 'Autrice')]);
  const call = async (person, path, method = 'GET', body, headers) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id, ...headers } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} ${status} ${data?.code}`); return data; };
  const { organization } = await ok(admin, '/api/organizations', 'POST', { name: 'Espace' });
  const path = `/api/organizations/${organization.id}`;
  const space = outsideRoom(database.path)((await ok(admin, `${path}/spaces`, 'POST', { name: 'Salon' })).space);
  const { token } = await ok(admin, `${path}/invites`, 'POST', {});
  await ok(editor, '/api/organization-invites/redeem', 'POST', { token });
  await ok(admin, `/api/spaces/${space.id}/members/${editor.id}`, 'PUT', { role: 'editor' });
  const { state: draft } = await ok(admin, `${path}/classification`, 'PUT', { expectedVersion: 0, catalog: { defaultId: 'bas', labels: levels } });
  const { state: published } = await ok(admin, `${path}/classification/publish`, 'POST', { expectedVersion: draft.version });
  const rules = amounts.map((amount, index) => ({ id: `r${index}`, name: `Règle ${index}`, phrases: [`Montant ${amount}`], objectTypes: ['sticky'], minimumLabelId: levels[1 + index % 2].id }));
  await ok(admin, `${path}/data-discovery`, 'PUT', { expectedVersion: 0, catalogVersion: published.publishedVersion, rules });
  await ok(admin, `${path}/data-discovery/schedule`, 'PUT', { expectedVersion: 0, enabled: true });
  const { automation } = await ok(admin, `${path}/classification/automation`, 'PUT', { expectedVersion: 0, enabled: true });
  const impact = async () => (await ok(admin, `${path}/classification/automation-impact?version=${automation.version}`)).impact;

  const { board } = await ok(editor, '/api/boards', 'POST', { name: 'Fermé', spaceId: space.id });
  assert.equal((await call(admin, `/api/boards/${board.id}`)).status, 404);
  const { draftScope } = await ok(editor, `/api/boards/${board.id}`);
  if (text) {
    const live = connectBoard(app.url, board.id, editor.cookie);
    t.after(() => live.close());
    await live.open;
    const id = randomUUID();
    live.send({ type: 'op', draftScope, op: { id, kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 150, h: 132, text } } });
    await live.next(message => message.opId === id || message.op?.id === id);
  }
  const level = async () => (await ok(editor, `/api/boards/${board.id}/classification`)).classification.labelId;
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  // L’analyse porte sur la dernière version du tableau, celle qui contient le montant.
  const scanned = () => db.prepare('SELECT 1 FROM board_discovery_jobs j JOIN boards b ON b.id = j.board_id WHERE j.board_id = ? AND j.result IS NOT NULL AND j.board_revision = b.revision').get(board.id);
  for (let left = 300; left && !scanned(); left -= 1) await wait(25);
  const before = await impact();
  await ok(admin, `${path}/classification/automation`, 'POST', { expectedVersion: before.version, catalogVersion: before.catalogVersion, discoveryVersion: before.discoveryVersion, scheduleVersion: before.scheduleVersion });
  const expected = text ? 'reached' : 'bas';
  for (let left = 300; left && text && await level() === 'bas'; left -= 1) await wait(25);
  await wait(text ? 0 : 400);
  const reached = await level();
  if (expected === 'bas') assert.equal(reached, 'bas');
  else assert.notEqual(reached, 'bas', 'the analysis did raise the level');

  // Ensuite, l’administration retire le niveau du milieu : ni l’aperçu ni la publication ne disent qui le portait.
  await ok(admin, `${path}/data-discovery`, 'PUT', { expectedVersion: 1, catalogVersion: published.publishedVersion, rules: [] });
  const { state: next } = await ok(admin, `${path}/classification`, 'PUT', { expectedVersion: published.version, catalog: { defaultId: 'bas', labels: [levels[0], levels[2]] } });
  const review = (await ok(admin, `${path}/classification/impact?version=${next.version}`)).impact;
  const publication = await call(admin, `${path}/classification/publish`, 'POST', { expectedVersion: next.version });
  const { events } = await ok(admin, `${path}/audit?limit=100`);
  const window = await ok(admin, `${path}/audit/changes`);
  const { events: changes } = await ok(admin, `${path}/audit/changes?start=${window.start}&through=${window.through}`);
  assert.deepEqual([window.through, window.start], [events[0].id, events.at(-1).id], 'the window names no event left out');
  const csv = await (await fetch(`${app.url}${path}/audit/export?details=classification`, { headers: { Cookie: admin.cookie, 'X-Canevif-Account': admin.id } })).text();
  const { checks } = (await ok(admin, `${path}/overview`)).overview ?? await ok(admin, `${path}/overview`);
  assert.equal((await ok(admin, `${path}/audit?affected=${board.id}`)).events.length, 0, 'knowing the identifier confirms nothing');
  for (const answer of [JSON.stringify([events, changes]), csv]) assert.equal(answer.includes(board.id), false);
  assert.ok(events.some(({ type, boardWithheld }) => type === 'board.created' && boardWithheld), 'the action itself stays');
  assert.ok((await ok(editor, `/api/boards/${board.id}/classification`)).classification.labelId !== 'moyen');

  const shape = list => list.map(({ type, boardId, boardWithheld, classification, role }) => ({ type, boardId, boardWithheld, classification, role }));
  return { reached, seen: { before, review, publication: [publication.status, publication.data], events: shape(events), changes: shape(changes), checks,
    csv: csv.split('\r\n').map(line => line.split(',')[1]) } };
}

test('no answer to an administrator tells two contents of a closed board apart', { timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false, discoveryScheduleOptions: { pollMilliseconds: 20 } });
  t.after(async () => { await app.close(); await database.close(); });
  const drawn = amounts[Math.floor(Math.random() * 12) * 2];
  const other = amounts[1 + Math.floor(Math.random() * 12) * 2];
  const [first, second, empty] = [await answers(t, app, database, `Montant ${drawn}`), await answers(t, app, database, `Montant ${other}`), await answers(t, app, database, null)];
  assert.deepEqual([first.reached, second.reached, empty.reached], ['moyen', 'haut', 'bas'], `montants ${drawn} et ${other}`);
  assert.deepEqual(second.seen, first.seen);
  assert.deepEqual(empty.seen, first.seen);
});
