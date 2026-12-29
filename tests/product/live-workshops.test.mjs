/** L’atelier en cours se garde et se reprend (server/live-workshops.mjs), et rien de caché ne se montre au passage. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { createLive } from '../../server/live.mjs';
import { createLiveWorkshops, createWorkshopKeeper, comesBack, tabName } from '../../server/live-workshops.mjs';
import { nextPresentation } from '../../src/workshopReturn.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const options = { timeout: 30_000 };
const isShown = ({ type }) => type === 'shared-presentation';

async function fixture(t, { graceMs = 5_000 } = {}) {
  const database = await temporaryDatabase();
  const settings = { sharedPresentationOptions: { graceMs } };
  let app = await startServer(database.path, settings);
  const sockets = [];
  const drop = () => { for (const { socket } of sockets.splice(0)) socket.terminate(); };
  t.after(async () => { drop(); await app.close(); await database.close(); });
  const [owner, editor, guest] = await Promise.all(['Alix', 'Nour', 'Luc'].map(name => account(app.url, name)));
  const frames = ['Accueil', 'Budget réservé', 'Suite'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 500, y: 0, w: 420, h: 270 }));
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Atelier', objects: frames } });
  const id = imported.data.board.id;
  const call = (user, suffix, body, method = body ? 'POST' : 'GET') => request(app.url, `/api/boards/${id}${suffix}`, { cookie: user.cookie, method, body });
  const share = (user, role) => call(owner, '/share', { email: user.email, role });
  for (const user of [editor, guest]) assert.equal((await share(user, 'editor')).status, 200);
  async function open(user, tab = randomUUID()) {
    const client = connectBoard(app.url, id, user.cookie, [...['presentationVeil', 'presentationComments', 'presentationCommentPosting', 'followControls'].map(name => [name, '1']), ['account', user.id], ['tab', tab], ['page', 'canevif']]);
    const log = [];
    client.socket.on('message', raw => log.push(JSON.parse(raw)));
    sockets.push(client);
    await client.open;
    const snapshot = await client.next(({ type }) => type === 'snapshot');
    return { ...client, log, tab, snapshot, command: (type, fields) => client.send({ type, draftScope: snapshot.draftScope, ...fields }),
      shown: async (matches, timeout) => (await client.next(message => isShown(message) && matches(message.presentation), timeout)).presentation };
  }
  const sql = work => { const db = new DatabaseSync(database.path); try { return work(db); } finally { db.close(); } };
  return { owner, editor, guest, frames, id, call, share, open, sql, drop,
    rows: () => sql(db => db.prepare('SELECT kind, host_id, state FROM live_workshops ORDER BY kind').all()),
    /** Le processus s’arrête et repart : ses connexions tombent sans que les pages l’aient voulu. */
    async restart(between = () => {}) { await app.close(); sockets.length = 0; await between(); app = await startServer(database.path, settings); } };
}
/** La deuxième zone, préparée sous voile. */
async function veiled({ open, editor, frames }) {
  const host = await open(editor);
  host.command('shared-presentation-start');
  const { id } = await host.shown(state => state?.canControl);
  host.command('shared-presentation-veil', { id, step: 0, veiled: true });
  await host.shown(state => state?.veiled);
  const index = host.snapshot.objects.findIndex(({ text }) => text === 'Budget réservé');
  host.command('shared-presentation-frame', { id, step: 1, frameId: host.snapshot.objects[index].id });
  await host.shown(state => state?.step === 2);
  return { host, id, secret: host.snapshot.objects[index].id, frames };
}
const ended = async find => { for (let turn = 0; turn < 100; turn++) { if (!find().length) return; await pause(30); } assert.fail('l’atelier est resté en base'); };

test('après un redémarrage le voile est déjà posé, et seul l’onglet qui animait reprend la main', options, async t => {
  const f = await fixture(t);
  const { host, id, secret } = await veiled(f);
  await f.restart();
  // Une autre personne arrive la première, puis une autre page du même compte, puis quelqu’un qui emprunte le nom de l’onglet.
  const [guest, second, impostor] = [await f.open(f.guest), await f.open(f.editor), await f.open(f.guest, host.tab)];
  for (const client of [guest, second, impostor]) {
    assert.equal(client.snapshot.presentationIdle, false);
    const state = await client.shown(Boolean);
    assert.equal(state.veiled, true);
    assert.equal(state.canControl, undefined);
    client.command('shared-presentation-veil', { id, step: 2, veiled: false });
    assert.equal((await client.next(({ type }) => type === 'error')).code, 'shared_presentation_host_required');
  }
  const back = await f.open(f.editor, host.tab);
  const state = await back.shown(value => value?.canControl);
  assert.deepEqual([state.id, state.step, state.frameId, state.veiled], [id, 2, secret, true]);
  assert.ok(guest.log.filter(isShown).every(({ presentation }) => presentation?.veiled), 'le voile s’est levé sans l’animateur');
  back.command('shared-presentation-veil', { id, step: 2, veiled: false });
  assert.equal((await guest.shown(value => value && !value.veiled)).frameId, secret);
});

test('une page coupée retrouve sa présentation ; un départ voulu la termine et l’efface', options, async t => {
  const f = await fixture(t);
  const { host, id } = await veiled(f);
  const guest = await f.open(f.guest);
  await guest.shown(Boolean);
  host.socket.terminate();
  await pause(200);
  assert.ok(guest.log.filter(isShown).every(({ presentation }) => presentation));
  const back = await f.open(f.editor, host.tab);
  assert.equal((await back.shown(value => value?.canControl)).id, id);
  assert.deepEqual(f.rows().map(({ kind }) => kind), ['presentation']);
  await back.close();
  await guest.shown(value => value === null);
  await ended(f.rows);
});

test('un animateur qui ne revient pas laisse finir sa présentation et ses groupes, sans rien en garder', options, async t => {
  const f = await fixture(t, { graceMs: 600 });
  await veiled(f);
  await f.restart();
  const guest = await f.open(f.guest);
  assert.equal((await guest.shown(Boolean)).veiled, true);
  // Personne n’a levé le voile : la page est prévenue qu’elle doit rester couverte.
  assert.equal((await guest.next(message => isShown(message) && !message.presentation)).interrupted, true);
  assert.ok(guest.log.filter(isShown).every(({ presentation }) => !presentation || presentation.veiled));
  await ended(f.rows);
  const host = await f.open(f.owner);
  const frames = host.snapshot.objects.slice(0, 2);
  host.command('breakout-start', { rooms: frames.map(({ id }, index) => ({ frameId: id, name: `Groupe ${index}` })), assignments: [{ userId: f.guest.id, frameId: frames[1].id }] });
  await guest.next(({ type, session }) => type === 'breakout-state' && session?.frameId === frames[1].id);
  host.socket.terminate();
  await guest.next(({ type, session }) => type === 'breakout-state' && !session);
  await ended(f.rows);
});

test('des droits retirés pendant la coupure ne reviennent pas avec l’atelier', options, async t => {
  const f = await fixture(t);
  const { host } = await veiled(f);
  await f.restart();
  const guest = await f.open(f.guest);
  await guest.shown(Boolean);
  assert.equal((await f.share(f.editor, 'viewer')).status, 200);
  const back = await f.open(f.editor, host.tab);
  assert.equal((await guest.next(message => isShown(message) && !message.presentation)).interrupted, true);
  await pause(100);
  assert.ok(back.log.filter(isShown).every(({ presentation }) => !presentation?.canControl));
  await ended(f.rows);

  // Les sous-groupes : la place d’une personne qui ne modifie plus est retirée ; ceux d’une personne qui n’anime plus se terminent.
  const owner = await f.open(f.owner);
  const [first, second] = owner.snapshot.objects;
  owner.command('breakout-start', { rooms: [first, second].map(({ id }, index) => ({ frameId: id, name: `Groupe ${index}` })), assignments: [{ userId: f.guest.id, frameId: second.id }, { userId: f.owner.id, frameId: first.id }] });
  await owner.next(({ type, session }) => type === 'breakout-state' && session?.assignments.length === 2);
  await f.restart(() => f.sql(db => db.prepare('UPDATE board_draft_scopes SET draft_scope = ? WHERE board_id = ? AND user_id = ?').run(randomUUID(), f.id, f.guest.id)));
  const [again, member] = [await f.open(f.owner, owner.tab), await f.open(f.guest)];
  assert.equal(again.snapshot.breakoutIdle, false);
  assert.equal((await member.next(({ type }) => type === 'breakout-state')).session.frameId, null);
  await again.next(({ type, session }) => type === 'breakout-state' && session?.canControl && session.frameId === first.id && session.assignments.length === 1);
});

test('une manche privée l’emporte sur tout ce qui est enregistré', options, async t => {
  const f = await fixture(t);
  const { host } = await veiled(f);
  const [saved] = f.rows();
  const started = await f.call(f.owner, '/private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;
  assert.equal((await f.call(f.guest, '/private-workshop', { action: 'save-note', roundId, noteId: 'une', text: 'Confidence', x: 0, y: 0 })).status, 200);
  await ended(f.rows);
  // Comme si l’arrêt avait précédé l’effacement.
  await f.restart(() => f.sql(db => db.prepare('INSERT INTO live_workshops (board_id, kind, host_id, state, touched_at) VALUES (?, ?, ?, ?, ?)').run(f.id, saved.kind, saved.host_id, saved.state, Date.now())));
  const back = await f.open(f.editor, host.tab);
  assert.equal(back.snapshot.presentationIdle, true);
  assert.equal(back.snapshot.privateRoundActive, true);
  await pause(200);
  assert.ok(!JSON.stringify(back.log).includes('Confidence'));
  assert.ok(!JSON.stringify((await f.call(f.editor, '/private-workshop')).data).includes('Confidence'));
  assert.deepEqual((await f.call(f.guest, '/private-workshop')).data.notes.map(({ text }) => text), ['Confidence']);
  await ended(f.rows);
});

test('la vue retenue et les curseurs masqués reviennent avant la personne qui anime', options, async t => {
  const f = await fixture(t);
  const host = await f.open(f.owner);
  const [editor, guest] = [await f.open(f.editor), await f.open(f.guest)];
  for (const client of [editor, guest]) client.send({ type: 'follow', userId: f.owner.id });
  await host.next(({ type, count }) => type === 'followers' && count === 2);
  host.send({ type: 'follow-hold', active: true });
  host.send({ type: 'cursor-policy', animatorsOnly: true });
  await guest.next(({ type, active }) => type === 'follow-hold' && active);
  await guest.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
  await f.restart();
  const [first, watcher] = [await f.open(f.editor), await f.open(f.guest)];
  first.send({ type: 'follow', userId: f.owner.id, resume: true });
  first.send({ type: 'presence', x: 4321, y: 5, active: true });
  // Une page ancienne, ou un suivi neuf, n’attend personne.
  watcher.send({ type: 'follow', userId: f.owner.id });
  assert.equal((await watcher.next(({ type }) => type === 'follow-ended')).reason, 'left');
  await watcher.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
  await pause(300);
  // La place seule, écrite comme un nombre : ces quatre chiffres se suivent aussi, par hasard, dans un identifiant ou une date.
  assert.doesNotMatch(JSON.stringify(watcher.log), /[:[,]4321[,}\]]/u, 'un curseur masqué s’est montré');
  const back = await f.open(f.owner, host.tab);
  await back.next(({ type, count, hold }) => type === 'followers' && count === 1 && hold);
  await first.next(({ type, active }) => type === 'follow-hold' && active);
  assert.ok(!first.log.some(({ type }) => type === 'follow-ended'));
});

test('une ligne ancienne ou illisible ne se reprend pas, un tableau archivé n’en garde aucune, et rien n’y vient du contenu', options, async t => {
  const f = await fixture(t);
  const { host } = await veiled(f);
  const [row] = f.rows();
  assert.ok(!/Budget|Alix|Nour|@/u.test(JSON.stringify(row)));
  assert.deepEqual(Object.keys(JSON.parse(row.state)).sort(), ['abilities', 'commentsOpen', 'frameId', 'id', 'index', 'lifts', 'mode', 'plan', 'scope', 'step', 'tab', 'veiled']);
  const change = (column, value) => () => f.sql(db => db.prepare(`UPDATE live_workshops SET ${column} = ?`).run(value));
  await f.restart(change('touched_at', Date.now() - 6 * 60_000));
  assert.equal((await f.open(f.editor, host.tab)).snapshot.presentationIdle, true);
  f.sql(db => db.prepare('DELETE FROM live_workshops').run());
  await veiled(f);
  await f.restart(change('state', '{"id":'));
  assert.equal((await f.open(f.editor)).snapshot.presentationIdle, true);
  f.sql(db => db.prepare('DELETE FROM live_workshops').run());
  await veiled(f);
  assert.equal((await f.call(f.owner, '/archive', {})).status, 200);
  await ended(f.rows);
});

test('un autre pod sait que des groupes travaillent, et ne le croit pas au-delà de cinq minutes', options, async t => {
  const { sql, id } = await fixture(t);
  sql(db => {
    const workshops = createLiveWorkshops(db);
    const state = { hostId: randomUUID(), id: 'x' };
    const age = minutes => db.prepare('UPDATE live_workshops SET touched_at = touched_at - ?').run(minutes * 60_000);
    assert.equal(workshops.has(id, 'breakout'), false);
    workshops.write(id, 'breakout', state);
    // L’horloge de ce pod n’y change rien : celle de PostgreSQL compte seule.
    const ahead = t.mock.method(Date, 'now', () => 4e12);
    workshops.sweep();
    assert.deepEqual([workshops.has(id, 'breakout'), workshops.has(id, 'presentation')], [true, false]);
    workshops.write(id, 'breakout', state);
    ahead.mock.restore();
    age(4);
    assert.equal(workshops.has(id, 'breakout'), true);
    age(2);
    assert.equal(workshops.has(id, 'breakout'), false);
    workshops.sweep();
    assert.equal(db.prepare('SELECT count(*) AS n FROM live_workshops').get().n, 0);
  });
});

test('rien ne s’annonce avant d’être en base, la dernière version l’emporte, et un bail perdu arrête tout', async () => {
  const saves = [];
  let lost = false;
  const seen = [];
  const keeper = createWorkshopKeeper({ save: (board, kind, kept, done) => saves.push({ kept, done }), onError: () => lost, retryDelay: 5 });
  keeper.keep('t', 'presentation', { step: 1 }, () => seen.push(1));
  keeper.settled('t', 'presentation', () => seen.push('arrivée'));
  keeper.keep('t', 'presentation', { step: 2 });
  keeper.keep('t', 'presentation', { step: 3 }, () => seen.push(3));
  assert.deepEqual(saves.map(({ kept }) => kept), [{ step: 1 }]);
  saves[0].done();
  assert.deepEqual([seen, saves[1].kept, keeper.busy('t')], [[1, 'arrivée'], { step: 3 }, true], 'l’étape 2, déjà dépassée, ne s’écrit pas');
  assert.deepEqual(keeper.pending('t', 'presentation'), { kept: { step: 3 } });
  saves[1].done(Object.assign(new Error('coupure'), { code: 'X' }));
  await pause(20);
  assert.deepEqual([seen, saves[2].kept], [[1, 'arrivée'], { step: 3 }]);
  saves[2].done();
  assert.deepEqual([seen, keeper.busy('t'), keeper.holds('t')], [[1, 'arrivée', 3], false, true]);
  keeper.keep('t', 'presentation', { step: 3 }, () => seen.push('même'));
  assert.equal(saves.length, 3, 'un état inchangé ne s’écrit pas');
  lost = true;
  keeper.keep('t', 'presentation', { step: 4 }, () => seen.push(4));
  saves[3].done(new Error('bail'));
  await pause(20);
  assert.deepEqual([seen.includes(4), saves.length, keeper.busy('t')], [false, 4, false]);
});

test('un atelier en cours réécrit sa ligne en entier ; le même état redemandé pendant son écriture s’annonce', () => {
  const saves = [];
  const seen = [];
  const keeper = createWorkshopKeeper({ save: (board, kind, kept, done) => saves.push({ kind, kept, done }) });
  keeper.adopt('t', 'breakout', { id: 'x' });
  keeper.refresh('t');
  assert.deepEqual([saves.length, saves[0].kept, keeper.busy('t'), keeper.holds('t')], [1, { id: 'x' }, true, true]);
  keeper.settled('t', 'breakout', () => seen.push('arrivée'));
  keeper.keep('t', 'breakout', { id: 'x' }, () => seen.push('même'));
  keeper.refresh('t');
  saves[0].done();
  assert.deepEqual([seen, saves.length, keeper.busy('t')], [['arrivée', 'même'], 1, false]);
  keeper.keep('t', 'breakout', null);
  saves[1].done();
  keeper.refresh('t');
  assert.equal(saves.length, 2, 'un atelier fini ne revient pas');
});

test('des changements sans fin ne retardent pas une annonce, et une annonce qui échoue ne prive pas les suivantes', () => {
  const saves = [];
  const seen = [];
  const failures = [];
  const keeper = createWorkshopKeeper({ save: (board, kind, kept, done) => saves.push(done), report: error => failures.push(error.message) });
  keeper.keep('t', 'breakout', { step: 0 }, () => { throw new Error('page'); });
  keeper.settled('t', 'breakout', ({ step }) => seen.push(step));
  for (let step = 1; step < 5; step++) {
    keeper.keep('t', 'breakout', { step }, kept => seen.push(`${step} su ${kept.step}`));
    saves.at(-1)();
  }
  assert.deepEqual([seen, failures, saves.length], [[0, '1 su 1', '2 su 2', '3 su 3'], ['page'], 5]);
});

test('une base coupée pendant une écriture ne fait oublier ni le voile ni les curseurs masqués', options, async t => {
  const f = await fixture(t);
  const { host, id } = await veiled(f);
  const [guest, owner] = [await f.open(f.guest), await f.open(f.owner)];
  await guest.shown(Boolean);
  const rename = (from, to) => f.sql(db => db.exec(`ALTER TABLE ${from} RENAME TO ${to}`));
  rename('live_workshops', 'live_workshops_away');
  // Ce qui cache part sans attendre la base ; ce qui montre l’attend.
  host.command('shared-presentation-veil', { id, step: 2, veiled: false });
  owner.send({ type: 'cursor-policy', animatorsOnly: true });
  await guest.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
  await pause(200);
  assert.ok(guest.log.filter(isShown).every(({ presentation }) => presentation.veiled), 'une révélation s’est montrée avant d’être en base');
  host.command('shared-presentation-veil', { id, step: 3, veiled: true });
  await guest.shown(state => state?.step === 4 && state.veiled);
  f.drop();
  await pause(50);
  // La base répond de nouveau, mais garde encore l’état d’avant : l’écriture ne se refait qu’au bout d’une seconde.
  rename('live_workshops_away', 'live_workshops');
  const early = await f.open(f.guest);
  assert.equal(early.snapshot.presentationIdle, false);
  await early.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
  assert.deepEqual((({ veiled: covered, step }) => [covered, step])(await early.shown(Boolean)), [true, 4]);
  await ended(() => f.rows().some(({ state }) => JSON.parse(state).step === 4) ? [] : [1]);
});

test('la première page revenue qui repart n’efface pas l’atelier des autres', options, async t => {
  const f = await fixture(t);
  const { host, id } = await veiled(f);
  await f.restart();
  const first = await f.open(f.guest);
  await first.shown(Boolean);
  await first.close();
  await pause(100);
  const back = await f.open(f.editor, host.tab);
  assert.deepEqual((({ id: same, veiled: covered }) => [same, covered])(await back.shown(value => value?.canControl)), [id, true]);
});

test('les curseurs restent masqués quand la personne qui anime est coupée et que la dernière page se ferme', options, async t => {
  const f = await fixture(t);
  const [owner, guest] = [await f.open(f.owner), await f.open(f.guest)];
  owner.send({ type: 'cursor-policy', animatorsOnly: true });
  await guest.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
  owner.socket.terminate();
  await pause(100);
  await guest.close();
  await pause(100);
  const back = await f.open(f.owner, owner.tab);
  await back.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
});

test('les réactions restent coupées après un redémarrage, puis se rendent', options, async t => {
  const f = await fixture(t);
  const [owner, guest] = [await f.open(f.owner), await f.open(f.guest)];
  owner.send({ type: 'reaction-policy', animatorsOnly: true });
  await guest.next(({ type, animatorsOnly }) => type === 'reaction-policy' && animatorsOnly);
  await ended(() => f.rows().some(({ state }) => JSON.parse(state).muteReactions) ? [] : [1]);
  await f.restart();
  const [back, again] = [await f.open(f.owner, owner.tab), await f.open(f.guest)];
  await again.next(({ type, animatorsOnly }) => type === 'reaction-policy' && animatorsOnly);
  back.send({ type: 'reaction-policy', animatorsOnly: false });
  await again.next(({ type, animatorsOnly }) => type === 'reaction-policy' && !animatorsOnly);
  await ended(() => f.rows());
});

test('une zone présentée sous sa pause, puis oubliée par une panne, se repose depuis le canevas', options, async t => {
  const f = await fixture(t);
  const [host, guest] = [await f.open(f.editor), await f.open(f.guest)];
  host.command('shared-presentation-start');
  const { id } = await host.shown(state => state?.canControl);
  host.command('shared-presentation-mode', { id, step: 0, mode: 'canvas' });
  await host.shown(state => state?.canvas);
  host.command('shared-presentation-veil', { id, step: 1, veiled: true });
  assert.equal((await host.next(({ type }) => type === 'error')).code, 'shared_presentation_canvas_active');
  host.command('shared-presentation-veil', { id, step: 1, veiled: true, forgotten: true });
  const state = await guest.shown(value => value?.veiled);
  assert.deepEqual([state.canvas, state.step, state.lifts], [undefined, 2, 0]);
  host.command('shared-presentation-veil', { id, step: 2, veiled: false });
  assert.equal((await guest.shown(value => value?.step === 3)).lifts, 1);
});

test('une reprise qui échoue n’ouvre pas le tableau sans son voile', options, async t => {
  const user = { id: randomUUID(), name: 'Alix' };
  const boardId = randomUUID();
  const session = { user, hash: randomUUID(), expiresAt: Date.now() + 60_000 };
  const kept = { id: randomUUID(), step: 1, index: 0, frameId: 'zone', plan: false, mode: 'frames', veiled: true, commentsOpen: false, scope: randomUUID(), tab: randomUUID(), abilities: [] };
  let failures = 1;
  t.mock.method(console, 'error', () => {});
  const live = createLive({
    organizationSsoActive: true,
    presentationSequences: { sharedDeck() { if (failures-- > 0) throw Object.assign(new Error('coupure'), { code: '08006' }); return [{ id: 'zone' }]; }, isLiveRootFrame: () => true },
    sharedPresentationPlan: () => ({ steps: [] }),
    liveAdmission: () => ({ snapshot: { board: { id: boardId, role: 'viewer' }, objects: [], revision: 0 } }),
    canFacilitate: () => false, readTogether: (_kind, _args, work) => work(), withinBoard: (_board, work) => work(), sessionInfo: () => session,
    liveWorkshops: { read: () => ({ presentation: { hostId: randomUUID(), hostName: 'Nour', ...kept } }), write() {} },
  }, { readSession: () => session }, { schedule: () => () => {} }, () => true);
  const app = createServer();
  app.on('upgrade', (message, socket, head) => live.upgrade(message, socket, head, new URL(message.url, 'http://localhost')));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => { live.close(); app.closeAllConnections(); return new Promise(resolve => app.close(resolve)); });
  const attempt = () => connectBoard(`http://127.0.0.1:${app.address().port}`, boardId, 'session=essai', [['account', user.id], ['presentationVeil', '1'], ['presentationComments', '1'], ['presentationCommentPosting', '1']]);
  const refused = attempt();
  const received = [];
  refused.socket.on('message', raw => received.push(String(raw)));
  const [code] = await once(refused.socket, 'close');
  assert.deepEqual([code, received], [1012, []]);
  const admitted = attempt();
  assert.equal((await admitted.next(({ type }) => type === 'snapshot')).presentationIdle, false);
  admitted.socket.terminate();
});

test('la page ne découvre une projection en pause que si l’animateur la lève ou la termine', () => {
  const shown = { id: 'a', step: 4, veiled: true, lifts: 1, frameId: 'z', index: 0, count: 1, host: {}, commentsAvailable: true };
  const next = (following, ended) => nextPresentation('a', shown, following, ended);
  const covered = value => [value.id, value.veiled, value.interrupted, value.commentsAvailable];
  assert.deepEqual(covered(next(null)), ['a', true, true, undefined]);
  assert.equal(next(null, true), null);
  assert.deepEqual(covered(nextPresentation('a', next(null), null, true)), ['a', true, true, undefined], 'une fin tardive ne découvre pas');
  assert.deepEqual(covered(next({ id: 'b', step: 0 })), ['a', true, true, undefined], 'une autre présentation attend');
  // Le serveur a oublié la pause dans une panne : ni la reprise, ni l’étape suivante ne la lève.
  for (const step of [3, 4, 5, 9]) for (const canControl of [undefined, true]) {
    const held = next({ id: 'a', step, lifts: 1, canvas: true, canControl });
    assert.deepEqual([held.veiled, held.held, held.step, held.canvas, held.canControl], [true, true, step, undefined, canControl]);
    assert.equal(nextPresentation('a', held, { id: 'a', step: step + 1, lifts: 1 }).veiled, true);
    assert.equal(nextPresentation('a', held, { id: 'a', step: step + 1, lifts: 2 }).veiled, undefined);
  }
  assert.equal(next({ id: 'a', step: 5, lifts: 2 }).veiled, undefined, 'levée par l’animateur');
  // Une levée jamais enregistrée, puis oubliée : la suivante, la vraie, découvre bien.
  const older = next({ id: 'a', step: 2, lifts: 0 });
  assert.equal(older.veiled, true);
  assert.equal(nextPresentation('a', older, { id: 'a', step: 4, lifts: 1 }).veiled, undefined);
  assert.equal(nextPresentation(undefined, shown, null), null, 'une page qui ne suit pas ne se couvre pas');
  assert.equal(nextPresentation('a', { ...shown, veiled: undefined }, null), null);
});

test('après une écriture en erreur, l’état redemandé se réécrit et son annonce part une fois', async () => {
  const saves = [];
  let opened = true;
  const seen = [];
  const keeper = createWorkshopKeeper({ save: (board, kind, kept, done) => saves.push({ kept, done }), alive: () => opened, retryDelay: 5 });
  keeper.keep('t', 'follow', { hideCursors: true });
  saves[0].done();
  keeper.keep('t', 'follow', { hideCursors: false });
  keeper.keep('t', 'follow', { hideCursors: true }, () => seen.push('masqués'));
  saves[1].done(new Error('réponse perdue'));
  await pause(20);
  assert.deepEqual([saves.length, saves[2].kept, seen], [3, { hideCursors: true }, []]);
  // Salle fermée pendant la panne : l’état s’essaie encore, sans rien annoncer.
  opened = false;
  saves[2].done(new Error('coupure'));
  await pause(20);
  assert.deepEqual([saves.length, keeper.busy('t')], [4, true]);
  saves[3].done();
  assert.deepEqual([keeper.busy('t'), seen], [false, []]);
  // Un autre pod a tenu le tableau entre-temps : ce qui attendait ici ne l’emporte plus sur la base.
  keeper.keep('t', 'follow', { hideCursors: false });
  keeper.abandon('t');
  assert.equal(keeper.pending('t', 'follow'), undefined);
  saves[4].done(new Error('coupure'));
  await pause(20);
  assert.equal(saves.length, 5);
});

test('une ligne de curseurs illisible les garde masqués à chaque reprise', options, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  owner.send({ type: 'cursor-policy', animatorsOnly: true });
  await ended(() => f.rows().length ? [] : [1]);
  await f.restart(() => f.sql(db => db.prepare("UPDATE live_workshops SET state = '{'").run()));
  for (let turn = 0; turn < 2; turn++) {
    const guest = await f.open(f.guest);
    await guest.next(({ type, animatorsOnly }) => type === 'cursor-policy' && animatorsOnly);
    await ended(() => f.rows().some(({ state }) => JSON.parse(state).hideCursors) ? [] : [1]);
    await f.restart();
  }
});

test('seules les coupures que la page n’a pas voulues gardent sa place', () => {
  assert.deepEqual([1000, 1001, 1005, 1006, 1008, 1012, 1013].filter(comesBack), [1006, 1012, 1013]);
  const tab = randomUUID();
  assert.deepEqual([[tab], [], [tab, tab], ['x'], [`${tab}'`]].map(tabName), [tab, undefined, undefined, undefined, undefined]);
});
