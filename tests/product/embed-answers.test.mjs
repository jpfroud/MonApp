import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBodyBudget, createEmbedAnswers } from '../../server/embed-answers.mjs';
import { RequestError } from '../../server/validation.mjs';

/** Un tableau qui change, préparé en `cost` ms d’une horloge d’essai. */
function board({ cost = 10 } = {}) {
  const state = { time: 0, revision: 1, covers: '[]', open: true, prepared: 0, during: undefined };
  const answer = createEmbedAnswers({ now: () => state.time, async prepare() {
    state.prepared++;
    const { revision, covers } = state;
    await null;
    state.time += cost;
    state.during?.();
    return { stamp: String(revision), veil: covers, body: Buffer.from(`${revision} ${covers}`) };
  } });
  const authorize = () => { if (!state.open) throw new RequestError(404, 'gone', 'Retirée.'); return { stamp: String(state.revision), veil: state.covers }; };
  return { state, read: async () => (await answer('publication', authorize, {})).body.toString() };
}

test('une réponse sert à tous, et un changement la refait', async () => {
  const { state, read } = board();
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 50 }, read))), new Set(['1 []']));
  assert.equal(state.prepared, 1);
  state.revision = 2;
  assert.equal(await read(), '2 []');
  state.time += 60_000;
  await read();
  assert.equal(state.prepared, 3);
});

test('un droit retiré pendant la préparation retient la réponse', async () => {
  const { state, read } = board();
  state.during = () => { state.open = false; };
  await assert.rejects(read(), { status: 404 });
});

test('une étape masquée pendant la préparation ne sort pas, même d’un tableau long à préparer', async () => {
  const { state, read } = board({ cost: 200 });
  state.during = () => { state.covers = '["étape"]'; state.during = undefined; };
  assert.equal(await read(), '1 ["étape"]');
  state.covers = '["étape","autre"]';
  assert.equal(await read(), '1 ["étape","autre"]');
  // Un simple geste, lui, attend un peu.
  state.revision = 2;
  assert.equal(await read(), '1 ["étape","autre"]');
  state.time += 2000;
  assert.equal(await read(), '2 ["étape","autre"]');
});

test('un refus coûteux sert un moment à tous, puis se lève', async () => {
  const state = { time: 0, revision: 1, large: true, prepared: 0 };
  const answer = createEmbedAnswers({ now: () => state.time, async prepare() {
    state.prepared++;
    state.time += 100;
    if (state.large) throw new RequestError(404, 'too_large', 'Trop grand.');
    return { stamp: String(state.revision), veil: '', body: Buffer.from('lisible') };
  } });
  const read = () => answer('publication', () => ({ stamp: String(state.revision), veil: '' }), {});
  await assert.rejects(read(), { code: 'too_large' });
  state.revision = 2;
  await assert.rejects(read(), { code: 'too_large' });
  assert.equal(state.prepared, 1, 'un tableau actif ne se relit pas à chaque geste');
  Object.assign(state, { large: false, time: 5000 });
  assert.equal((await read()).body.toString(), 'lisible');
});

test('chaque publication et chaque langue a sa réponse ; une panne ne se garde pas', async () => {
  let broken = true;
  const answer = createEmbedAnswers({ async prepare({ name }) {
    if (broken) throw new Error('base muette');
    return { stamp: '1', veil: '', body: Buffer.from(name) };
  } });
  const read = async (key, name) => (await answer(key, () => ({ stamp: '1', veil: '' }), { name })).body.toString();
  await assert.rejects(read('a/fr', 'zone'), /base muette/u);
  broken = false;
  assert.deepEqual(await Promise.all([read('a/fr', 'zone'), read('a/en', 'area'), read('b/fr', 'autre')]), ['zone', 'area', 'autre']);
  assert.equal(await read('a/fr', 'jamais relu'), 'zone');
});

test('des contenus successifs retenus par des lecteurs lents ont leur part, et le même ne compte qu’une fois', () => {
  const hold = createBodyBudget({ most: 25, busy: () => new Error('occupé') });
  const [first, second, third] = [Buffer.alloc(10), Buffer.alloc(10), Buffer.alloc(10)];
  const releases = Array.from({ length: 50 }, () => hold(first));
  hold(second);
  assert.throws(() => hold(third), /occupé/u);
  for (const release of releases) { release(); release(); }
  hold(third);
  // Seul, un contenu plus grand que la part passe quand même.
  createBodyBudget({ most: 5, busy: () => new Error('occupé') })(first);
});
