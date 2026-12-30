import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTypingSender } from '../../src/typing/typing-previews.ts';

globalThis.window ??= globalThis;
const pause = time => new Promise(resolve => { setTimeout(resolve, time); });
function sender(t) {
  const sent = [], busy = new Set();
  const typing = createTypingSender({ connection: () => ({ waiting: 0, post: message => sent.push(message) }), hidden: () => false, awaits: id => busy.has(id) });
  t.after(() => typing.close());
  typing.applyPolicy('un');
  const write = (objectId, text) => typing.write({ objectId, text, base: '', changed: text !== '' });
  return { typing, sent, busy, write, shown: () => sent.some(({ text }) => text) };
}

test('la marque d’une manche manquée attend l’écriture retenue, même si un autre champ s’ouvre', async t => {
  const { typing, busy, write } = sender(t);
  write('a', 'avant');
  typing.miss();
  busy.add('a');
  typing.finish();
  write('b', 'après');
  await pause(200);
  assert.deepEqual([typing.missed('a'), typing.missed('b')], [true, false]);
  busy.clear();
  await pause(200);
  assert.equal(typing.missed('a'), false);
});

test('un champ fermé juste avant le retour garde la marque tant que son écriture attend, puis la perd', async t => {
  const { typing, busy, write } = sender(t);
  write('a', 'avant');
  busy.add('a');
  typing.finish();
  await pause(20);
  typing.miss();
  assert.equal(typing.missed('a'), true);
  await pause(200);
  assert.equal(typing.missed('a'), true);
  busy.clear();
  await pause(200);
  assert.equal(typing.missed('a'), false);
});

test('un texte rendu à son auteur ne se montre pas avant qu’il l’enregistre', async t => {
  const { typing, sent, write, shown } = sender(t);
  write('a', 'avant');
  await pause(200);
  typing.miss();
  sent.length = 0;
  typing.accept('a');
  assert.equal(typing.missed('a'), false);
  write('a', 'avant, corrigé');
  await pause(400);
  assert.equal(shown(), false);
  typing.finish();
  await pause(150);
  write('a', 'pour tous');
  await pause(400);
  assert.equal(shown(), true);
});
