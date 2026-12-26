/** La revue des droits d’un pod (server/pod-rights.mjs), seule : ce qu’elle confirme, ce qu’elle ferme et ce qu’elle laisse partir. Deux vrais pods : tests/postgres/service/pod-rights.test.mjs. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as turn, setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { askedBy, asks, reads, unasked, visits } from '../../server/asker.mjs';
import { createActivityWriteQueue } from '../../server/activity-write-queue.mjs';
import { createBoardReads } from '../../server/board-reads.mjs';
import { createPodNews } from '../../server/pod-news.mjs';
import { createPodRights } from '../../server/pod-rights.mjs';

const board = '11111111-1111-4111-8111-111111111111';
const page = (userId, more = {}) => ({ boardId: board, userId, sessionHash: `s-${userId}`, role: 'editor', draftScope: 'd', principal: null, ...more });

function fixture(t, { others = ['2'], pages = [], wait = 60_000 } = {}) {
  const f = { others, pages, said: [], refreshed: [], shut: [], ended: [], returning: [], reads: [], errors: [], hints: [], loads: [], cuts: 0, closed: new Set(), gone: new Set() };
  f.news = createPodNews();
  const noted = name => (...args) => f.hints.push([name, ...args]);
  f.live = { pages: () => f.pages, refreshMembers(id) { f.refreshed.push(id); if (f.broken === id) throw new Error('illisible'); }, closeBoard: id => f.shut.push(id), cutUnsent() { f.cuts++; }, publishNotifications: noted('notifications'), publishOrganizationChange: noted('organization'),
    publishAccountNotificationsChange: noted('account'), publishAccessRequests: noted('access'), publishCommentFollowChange: noted('follow') };
  f.store = { otherPods: () => f.others, tellPods: (...said) => f.said.push(said), onRights(listener) { f.taken = listener; },
    standing: asked => f.standing(asked) };
  f.standing = asked => ({ open: asked.map(({ sessionHash }) => sessionHash).filter(hash => !f.closed.has(hash)), barred: f.barred?.(asked) ?? [],
    access: { [board]: Object.fromEntries(asked.filter(({ userId }) => !f.gone.has(userId)).map(({ userId }) => [userId, ['editor', 'd']])) } });
  // Chaque lecture attend qu’on lui réponde, sauf si `f.instant`.
  f.instant = true;
  f.alive = true;
  f.desks = { run(_key, name, [asked], done) {
    assert.equal(name, 'standing');
    const value = f.standing(asked);
    if (f.instant) done(undefined, value); else f.reads.push(error => done(error, value));
  } };
  f.rights = createPodRights({ pods: { news: f.news, number: () => 1, alive: () => f.alive }, store: f.store, desks: f.desks, live: f.live, carried: () => f.loads, endSessions: (hashes, { renewed = false } = {}) => { f.ended.push(...hashes); if (renewed) f.returning.push(...hashes); }, wait, report: error => f.errors.push(error) });
  t.after(() => f.rights.close());
  f.confirmed = () => f.said.filter(([kind]) => kind === 'rights-seen').flatMap(([, , detail]) => detail.split(' '));
  return f;
}
function answering(method = 'GET', url = `/api/boards/${board}/history`) {
  const response = Object.assign(new EventEmitter(), { req: { method, url }, statusCode: 200, headersSent: false, sent: undefined, destroyed: false,
    write(part) { (response.parts ??= []).push(part); }, end(body) { response.sent = body; }, destroy() { response.destroyed = true; } });
  return response;
}
const settle = async () => { for (let step = 0; step < 5; step++) await turn(); };

test('un retrait ne se confirme que par une relecture partie après lui, et réussie', async t => {
  const f = fixture(t, { pages: [page('luc')] });
  f.instant = false;
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'un' }]);
  await settle();
  assert.equal(f.reads.length, 1);
  f.gone.add('luc');
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'deux' }]);
  f.reads[0]();
  await settle();
  assert.deepEqual(f.confirmed(), ['un'], 'la première relecture ne sait rien du second retrait');
  assert.deepEqual(f.refreshed, []);
  f.reads[1](Object.assign(new Error('base muette'), { code: 'panne' }));
  await settle();
  assert.deepEqual(f.confirmed(), ['un']);
  f.instant = true;
  await pause(600);
  assert.deepEqual(f.confirmed(), ['un', 'deux']);
  assert.deepEqual(f.refreshed, [board]);
  assert.deepEqual(f.errors.map(({ code }) => code), ['panne']);
});

test('la page d’une identité prouvée de nouveau sur un autre pod revient ; celle d’une session fermée, non', async t => {
  const f = fixture(t, { pages: [page('luc'), page('ana')] });
  f.closed.add('s-luc').add('s-ana');
  // Le retrait se lit avant l’annonce qui l’explique : les deux arrivent ensemble.
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'un' }, { kind: 'renewed', subject: null, detail: 's-luc' }]);
  await settle();
  assert.deepEqual([f.ended.toSorted(), f.returning, f.confirmed()], [['s-ana', 's-luc'], ['s-luc'], ['un']]);
});

test('session fermée, rôle changé, connexion d’organisation refusée : seules les pages concernées bougent', async t => {
  const f = fixture(t, { pages: [page('luc'), page('ana')] });
  await f.rights.review();
  assert.deepEqual([f.refreshed, f.ended], [[], []]);
  f.closed.add('s-luc');
  await f.rights.review();
  assert.deepEqual([f.refreshed, f.ended], [[], ['s-luc']]);
  f.closed.clear();
  f.pages = [page('ana', { role: 'owner' })];
  await f.rights.review();
  assert.deepEqual(f.refreshed, [board]);
  f.pages = [page('luc'), page('ana')];
  f.barred = asked => [asked.findIndex(({ userId }) => userId === 'ana')];
  await f.rights.review();
  assert.deepEqual(f.refreshed, [board, board]);
});

test('la réponse à un retrait attend chaque pod en vie, et aucun autre', async t => {
  const f = fixture(t, { others: ['2', '3'] });
  const response = answering('DELETE', `/api/boards/${board}/share`);
  await f.rights.serving(response, () => { f.taken('jeton'); response.end('fait'); });
  await settle();
  assert.equal(response.sent, undefined);
  f.news.deliver([{ kind: 'rights-seen', subject: '2', detail: 'autre jeton' }]);
  await settle();
  assert.equal(response.sent, undefined);
  f.others = ['2']; // Le bail du troisième est fini.
  await pause(600);
  assert.equal(response.sent, 'fait');
});

test('sans certitude, aucune réponse de réussite ne part', async t => {
  const f = fixture(t, { wait: 100 });
  const response = answering('DELETE');
  await f.rights.serving(response, () => { f.taken('jeton'); response.end('fait'); });
  await pause(700);
  assert.deepEqual([response.sent, response.destroyed], [undefined, true]);
});

test('une lecture commencée avant un retrait ne part pas après lui', async t => {
  const f = fixture(t);
  // `lent` : la réponse est partie, le client n’a pas tout reçu.
  const read = async (method, during, { url, slow, boards = method === 'GET' ? [board] : undefined, member = true, detail = 'jeton' } = {}) => {
    const response = answering(method, url);
    await f.rights.serving(response, async () => {
      asks(member ? { user: { id: 'luc' }, hash: 's-luc' } : null);
      if (boards) reads(boards);
      if (slow) response.end('contenu');
      await turn();
      during(response);
      f.news.deliver([{ kind: 'rights', subject: board, detail }]);
      await settle();
      if (!slow && !response.destroyed) response.end('contenu');
    });
    await settle();
    response.emit('close');
    return response;
  };
  assert.equal((await read('GET', () => {})).sent, 'contenu', 'la personne garde son droit');
  assert.deepEqual([(await read('GET', () => f.gone.add('luc'))).sent, (await read('POST', () => {})).sent], [undefined, 'contenu'], 'une écriture faite avant garde sa réponse');
  f.gone.clear();
  assert.equal((await read('POST', () => f.closed.add('s-luc'))).sent, undefined);
  f.closed.clear();
  // Un téléchargement déjà commencé s’arrête avant la confirmation.
  const slow = async (during, more) => (await read('GET', during, { slow: true, ...more })).destroyed;
  assert.equal(await slow(() => {}), false, 'la personne garde son droit');
  assert.equal(await slow(() => f.gone.add('luc')), true);
  f.gone.clear();
  assert.equal(await slow(() => f.closed.add('s-luc')), true);
  f.closed.clear();
  f.barred = asked => asked.map((_, rank) => rank);
  assert.deepEqual([await slow(() => {}), (await read('GET', () => {})).sent], [true, undefined], 'connexion de l’organisation');
  f.barred = undefined;
  // Une réponse qu’on ne sait pas rattacher à un droit, celle d’un visiteur par exemple, se coupe à tout retrait et reste quand un droit est donné.
  for (const more of [{ member: false }, { boards: null }]) assert.deepEqual([await slow(() => {}, more), await slow(() => {}, { ...more, detail: null })], [true, false]);
  assert.equal(await slow(() => {}, { url: '/assets/app.js', member: false, boards: null }), false, 'un fichier de l’application');
  for (const url of [`/./api/boards/${board}`, `/x/../api/boards/${board}`, `/%2e/api/boards/${board}`, `http://hote/api/boards/${board}`, 'http://[', '/scim/v2/Users']) {
    assert.equal(await slow(() => f.gone.add('luc'), { url }), true, url);
    f.gone.clear();
  }
  // Ce qu’une lecture montre sans le dire se redemande après un retrait, pas après un droit donné.
  assert.deepEqual([(await read('GET', () => {}, { boards: null })).sent, (await read('GET', () => {}, { boards: null, detail: null })).sent], [undefined, 'contenu']);
  // Réveillé sans bail, ce pod ne rend plus ce qu’il avait lu ; ce qui ne concerne personne part encore.
  f.gone.clear();
  f.alive = false;
  assert.deepEqual([(await read('GET', () => {})).sent, (await read('GET', () => {}, { url: '/api/health' })).sent], [undefined, 'contenu']);
});

test('les signaux d’une personne passent aux autres pods, une fois et sans contenu', async t => {
  const f = fixture(t);
  f.live.publishOrganizationChange('luc');
  f.live.publishOrganizationChange('luc');
  f.live.publishOrganizationChange('ana');
  f.live.publishAccessRequests('ana', board);
  await settle();
  assert.deepEqual(f.said, [['hint', null, 'publishOrganizationChange luc ana'], ['hint', board, 'publishAccessRequests ana']]);
  f.hints.length = 0;
  f.news.deliver([{ kind: 'hint', subject: board, detail: 'publishAccessRequests ana' }, { kind: 'hint', subject: null, detail: 'constructor ana' },
    { kind: 'inbox', subject: board, detail: 'luc ana' }, { kind: 'inbox', subject: board, detail: 'luc' }]);
  await settle();
  assert.deepEqual(f.hints, [['access', 'ana', board], ['notifications', ['luc', 'ana'], board]]);
  assert.equal(f.said.length, 2, 'un signal reçu ne repart pas');
});

test('sans bail, ce qui restait à envoyer s’arrête sans qu’aucune annonce arrive', async t => {
  const f = fixture(t);
  const [download, file] = [answering(), answering('GET', '/assets/app.js')];
  for (const response of [download, file]) await f.rights.serving(response, () => { response.end('contenu'); });
  f.alive = false;
  await pause(250);
  assert.deepEqual([download.destroyed, file.destroyed], [true, false]);
});

test('un tableau qui ne se relit pas ferme ses pages et ne retient aucun retrait', async t => {
  const other = '22222222-2222-4222-8222-222222222222';
  const f = fixture(t, { pages: [page('luc', { role: 'owner' }), page('ana', { boardId: other, role: 'owner' })] });
  f.broken = board;
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'jeton' }]);
  await settle();
  assert.deepEqual([f.shut, f.refreshed, f.confirmed()], [[board], [board, other], ['jeton']]);
});

test('cent retraits en attente ne posent qu’une question à la base', async t => {
  const f = fixture(t);
  let asked = 0;
  f.store.otherPods = () => { asked++; return f.others; };
  for (let rank = 0; rank < 100; rank++) f.taken(`jeton-${rank}`);
  await pause(1100);
  assert.ok(asked >= 2 && asked <= 4, `${asked} questions`);
});

test('ce pod n’arrive pas à relire ses pages : la réponse ne part pas, et l’arrêt ne reste pas suspendu', async t => {
  const f = fixture(t, { others: [], pages: [page('luc')], wait: 600 });
  f.desks.run = (_key, _name, _input, done) => done(new Error('base muette'));
  const [late, stopped] = [answering('DELETE'), answering('DELETE')];
  await f.rights.serving(late, () => { f.taken('un'); late.end('fait'); });
  await pause(1300);
  assert.deepEqual([late.sent, late.destroyed], [undefined, true]);
  await f.rights.serving(stopped, () => { f.taken('deux'); stopped.end('fait'); });
  f.rights.close();
  await settle();
  assert.deepEqual([stopped.sent, stopped.destroyed], [undefined, true]);
  const after = answering('DELETE');
  await f.rights.serving(after, () => { f.taken('trois'); after.end('fait'); });
  await settle();
  assert.deepEqual([after.sent, after.destroyed], [undefined, true]);
});

test('un retrait fait par un travail commun retient la réponse de chaque demande qu’il sert', async t => {
  const f = fixture(t);
  const queue = createActivityWriteQueue((works, requests) => unasked(() => { f.taken('jeton'); return works.map(work => ({ ok: true, value: work() })); }, requests));
  const response = answering('DELETE');
  await f.rights.serving(response, async () => { response.end(await queue.write(() => 'fait')); });
  await settle();
  assert.equal(response.sent, undefined);
  f.news.deliver([{ kind: 'rights-seen', subject: '2', detail: 'jeton' }]);
  await settle();
  assert.equal(response.sent, 'fait');
});

test('la réponse d’une visite ne s’arrête que si cette visite est finie', async t => {
  const f = fixture(t);
  let open = true;
  const response = answering('GET', '/api/visitors/board');
  await f.rights.serving(response, () => { visits(() => open); response.end('contenu'); });
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'un' }]);
  await settle();
  assert.equal(response.destroyed, false);
  open = false;
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'deux' }]);
  await settle();
  assert.equal(response.destroyed, true);
});

test('une réponse par morceaux est en route dès le premier', async t => {
  const f = fixture(t);
  const response = answering('POST', `/api/boards/${board}/ai/chat`);
  await f.rights.serving(response, () => { asks({ user: { id: 'luc' }, hash: 's-luc' }); reads([board]); response.write('un mot'); });
  f.gone.add('luc');
  f.news.deliver([{ kind: 'rights', subject: board, detail: 'jeton' }]);
  await settle();
  assert.equal(response.destroyed, true);
});

test('un retrait fait au nom d’une personne retient la réponse, où que le travail se joue', async t => {
  const f = fixture(t);
  const [annuaire, ici] = [answering('PATCH', '/scim/v2/Users/luc'), answering('DELETE')];
  await f.rights.serving(annuaire, () => { f.taken('un'); annuaire.end('fait'); });
  await f.rights.serving(ici, () => { askedBy({ userId: 'luc', sessionHash: 's-luc' }, () => f.taken('deux')); ici.end('fait'); });
  await settle();
  assert.deepEqual([annuaire.sent, ici.sent], [undefined, undefined]);
  f.news.deliver([{ kind: 'rights-seen', subject: '2', detail: 'un deux' }]);
  await settle();
  assert.deepEqual([annuaire.sent, ici.sent], ['fait', 'fait']);
});

test('une liste lue pendant un retrait se relit avant de partir', async t => {
  const f = fixture(t);
  let names = ['Atelier', 'Secret'];
  const waiting = [];
  const desks = { parallel: true, run: (_key, _name, input, done) => { input(); const value = names; waiting.push(() => done(undefined, value)); } };
  const readBoard = createBoardReads({ store: { confirmRead() {} }, desks, epoch: () => f.rights.withdrawn() });
  const response = answering('GET', '/api/boards');
  const served = f.rights.serving(response, async () => {
    asks({ user: { id: 'luc' }, hash: 's-luc' });
    response.end(await readBoard('boards', { response, userId: 'luc', sessionHash: 's-luc' }, {}));
  });
  names = ['Atelier'];
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'jeton' }]);
  waiting[0]();
  await settle();
  waiting[1]();
  await served;
  await settle();
  assert.deepEqual([waiting.length, response.sent, response.destroyed], [2, ['Atelier'], false]);
});

test('une connexion qui ferme l’ancienne session, ou qui croise un retrait, garde sa redirection', async t => {
  const f = fixture(t, { others: [] });
  for (const during of [() => f.taken('jeton'), () => f.news.deliver([{ kind: 'rights', subject: null, detail: 'ailleurs' }])]) {
    const response = answering('GET', '/api/auth/oidc/callback');
    await f.rights.serving(response, async () => {
      asks({ user: { id: 'luc' }, hash: 's-luc' });
      during();
      await settle();
      response.statusCode = 303;
      response.end('suite');
    });
    await settle();
    assert.deepEqual([response.sent, response.destroyed], ['suite', false]);
  }
});

test('un retrait sans rapport ne refait pas une longue archive', async t => {
  const f = fixture(t);
  let played = 0;
  const desks = { parallel: true, run(_key, _name, input, done) { input(); played++; f.news.deliver([{ kind: 'rights', subject: null, detail: `jeton-${played}` }]); done(undefined, 'archive'); } };
  const readBoard = createBoardReads({ store: { confirmRead() {} }, desks, epoch: () => f.rights.withdrawn() });
  assert.equal(await readBoard('archives', { response: {}, userId: 'luc', sessionHash: 's-luc' }, {}), 'archive');
  assert.equal(played, 1);
});

test('ce que ce pod porte pour un autre se coupe avant de confirmer, sauf ce que la personne lit encore', async t => {
  const f = fixture(t);
  const cut = [];
  const load = (name, right, waits = false) => ({ right, waits: () => waits, cut: () => cut.push(name) });
  f.loads = [load('luc', page('luc')), load('nour', page('nour')), load('jeton', undefined), load('nour lente', page('nour'), true)];
  f.gone.add('luc');
  f.instant = false;
  f.news.deliver([{ kind: 'rights', subject: null, detail: null }]);
  await settle();
  f.reads.shift()?.();
  await settle();
  assert.deepEqual([cut, f.cuts], [[], 0], 'un droit donné ne coupe rien');
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'un' }]);
  await settle();
  assert.deepEqual([cut, f.confirmed()], [[], []]);
  f.reads.shift()();
  await settle();
  assert.deepEqual([cut.sort(), f.cuts, f.confirmed()], [['jeton', 'luc'], 1, ['un']]);
  // Sans bail, seul s’arrête ce qui attend encore.
  cut.length = 0;
  f.alive = false;
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.ok(f.cuts > 1);
  assert.deepEqual([...new Set(cut)], ['nour lente']);
});

test('deux demandes d’une session au nom de comptes différents ont chacune leur verdict', async t => {
  const f = fixture(t);
  const cut = [];
  const load = (name, accountPins) => ({ right: page('luc', { principal: { accountPins } }), waits: () => false, cut: () => cut.push(name) });
  f.loads = [load('bon compte', ['luc']), load('autre compte', ['ana'])];
  f.barred = asked => asked.flatMap(({ principal }, rank) => principal.accountPins[0] === 'ana' ? [rank] : []);
  f.news.deliver([{ kind: 'rights', subject: null, detail: 'un' }]);
  await settle();
  assert.deepEqual(cut, ['autre compte']);
});
