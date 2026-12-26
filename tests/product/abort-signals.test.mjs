import assert from 'node:assert/strict';
import test from 'node:test';

const { anySignal } = await import('../../src/abort-signals.ts');

test('un signal combiné suit la première source qui s’arrête, garde sa raison et lâche les autres', () => {
  assert.equal(AbortSignal.any, anySignal);
  const [left, right] = [new AbortController(), new AbortController()];
  const signal = AbortSignal.any([left.signal, right.signal]);
  let heard = 0;
  signal.addEventListener('abort', () => heard++);
  assert.equal(signal.aborted, false);
  right.abort('fin');
  left.abort('trop tard');
  assert.deepEqual([signal.aborted, signal.reason, heard], [true, 'fin', 1]);
});

test('une source déjà arrêtée arrête aussitôt le signal combiné', () => {
  const signal = AbortSignal.any([new AbortController().signal, AbortSignal.abort('avant')]);
  assert.deepEqual([signal.aborted, signal.reason], [true, 'avant']);
  assert.equal(AbortSignal.any([]).aborted, false);
});

test('un délai combiné se déclenche avec sa raison', async () => {
  const signal = AbortSignal.any([new AbortController().signal, AbortSignal.timeout(20)]);
  await new Promise(resolve => signal.addEventListener('abort', resolve));
  assert.equal(signal.reason.name, 'TimeoutError');
});
