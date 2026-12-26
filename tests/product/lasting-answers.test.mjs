import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { asks, reads, visits } from '../../server/asker.mjs';
import { createLastingAnswers } from '../../server/lasting-answers.mjs';

const every = 40;
const later = ms => new Promise(resolve => setTimeout(resolve, ms));
function fixture(t) {
  const f = { gone: new Set(), closed: new Set(), left: new Set(), barred: [], scope: 'contribution', comments: true, asked: [], visited: [], errors: [] };
  f.lasting = createLastingAnswers({ every, report: error => f.errors.push(error), store: {
    standing(pages) {
      f.asked.push(pages.length);
      if (f.broken) throw new Error('base muette');
      return { open: pages.map(page => page.sessionHash).filter(hash => !f.closed.has(hash)), barred: f.barred,
        access: Object.fromEntries(['un', 'deux'].map(board => [board, Object.fromEntries(pages.filter(({ userId }) => !f.gone.has(`${userId} ${board}`)).map(({ userId }) => [userId, ['viewer', null]]))])) };
    },
    visitorLinks: { liveStates(connections) { f.visited.push(connections.length); return connections.map(({ sessionHash }) => f.left.has(sessionHash) ? null : { scope: f.scope, comments: f.comments }); } },
  } });
  t.after(() => f.lasting.close());
  /** Une réponse en route, au nom de `userId`. */
  f.send = async (userId, declare = () => reads(['un'], null), statusCode = 200) => {
    const response = Object.assign(new EventEmitter(), { statusCode, destroyed: false, write() {}, end() {}, destroy() { response.destroyed = true; response.emit('close'); } });
    await f.lasting.serving(response, async () => { if (userId) asks({ user: { id: userId }, hash: `s-${userId}` }); declare(); response.end('…'); });
    return response;
  };
  f.visit = (name, more) => f.send(undefined, () => visits(() => true, { sessionHash: name, linkId: 'lien', ...more }));
  return f;
}
const cut = answers => answers.map(({ destroyed }) => destroyed);

test('une réponse encore en route s’arrête quand son droit n’est plus là, et elle seule', async t => {
  const f = fixture(t);
  // Ana ne dit pas ce qu’elle lit : sa session compte. Une copie liée montre aussi son tableau d’origine.
  const answers = [await f.send('luc'), await f.send('nour'), await f.send('ana', () => {}), await f.send('eva', () => reads(['un', 'deux'], null)), await f.visit('v1'), await f.visit('v2')];
  await later(3 * every);
  assert.deepEqual(cut(answers), [false, false, false, false, false, false]);
  f.gone.add('luc un').add('eva deux');
  f.closed.add('s-ana');
  f.left.add('v1');
  await later(3 * every);
  assert.deepEqual(cut(answers), [true, false, true, true, true, false]);
  answers[1].emit('close');
  answers[5].emit('close');
  await later(3 * every);
  const { length } = f.asked;
  await later(3 * every);
  assert.equal(f.asked.length, length, 'plus rien en route : plus aucune question');
});

test('une preuve d’identité échue arrête aussi l’envoi ; une base muette ne coupe personne et n’épargne pas les visites', async t => {
  const f = fixture(t);
  f.broken = true;
  const luc = await f.send('luc');
  const visit = await f.visit('v1');
  f.left.add('v1');
  await later(3 * every);
  assert.deepEqual(cut([luc, visit]), [false, true]);
  assert.ok(f.errors.length);
  f.broken = false;
  f.barred = [0];
  await later(3 * every);
  assert.equal(luc.destroyed, true);
});

test('un lien ramené à la lecture, ou aux commentaires fermés, arrête ce que ce droit montrait, pas le tableau', async t => {
  const f = fixture(t);
  const scope = 'contribution';
  const answers = [await f.visit('v1'), await f.visit('v1', { scope }), await f.visit('v1', { scope, comments: true })];
  await later(3 * every);
  assert.deepEqual(cut(answers), [false, false, false]);
  f.comments = false;
  await later(3 * every);
  assert.deepEqual(cut(answers), [false, false, true]);
  f.scope = 'lecture';
  await later(3 * every);
  assert.deepEqual(cut(answers), [false, true, true]);
});

test('beaucoup de réponses lentes ne font qu’une question de comptes et une de visites, sans répéter un droit', async t => {
  const f = fixture(t);
  for (let turn = 0; turn < 100; turn++) { await f.send('luc'); await f.visit(`v${turn % 3}`); }
  const refused = await f.send('refusé', undefined, 404);
  await later(2.5 * every);
  assert.ok(f.asked.length && f.asked.length <= 3, String(f.asked.length));
  assert.deepEqual([new Set(f.asked), new Set(f.visited)], [new Set([1]), new Set([3])]);
  assert.equal(refused.destroyed, false);
});

test('une réponse arrivée aussitôt ne coûte aucune question, ni celle d’un client déjà parti', async t => {
  const f = fixture(t);
  for (let turn = 0; turn < 5; turn++) (await f.send('luc')).emit('close');
  const { promise: left, resolve: leaves } = Promise.withResolvers();
  const { promise: served, resolve: done } = Promise.withResolvers();
  const app = createServer((request, response) => {
    void f.lasting.serving(response, async () => {
      asks({ user: { id: 'luc' }, hash: 's-luc' });
      setImmediate(leaves);
      await once(response, 'close');
      response.end('…');
      done();
    });
  }).listen(0, '127.0.0.1');
  t.after(() => app.close());
  await once(app, 'listening');
  const request = get(`http://127.0.0.1:${app.address().port}`).on('error', () => {});
  await left;
  request.destroy();
  await served;
  assert.equal(f.lasting.size(), 0);
  await later(3 * every);
  assert.deepEqual(f.asked, []);
});
