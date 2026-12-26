import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const hook = registerHooks({ resolve: (specifier, context, next) => next(specifier === './access' ? './access.ts' : specifier, context) });
const { mostListedAddresses, readAddressList } = await import('../../src/sharing/address-list.ts');
hook.deregister();
const read = (text, options = {}) => readAddressList(text, { present: [], ...options }).map(({ line, address, refusal }) => [line, address, refusal ?? 'ok']);

test('a one-column file gives its addresses, and says why each other line is left out', () => {
  assert.deepEqual(read('\uFEFFAdresse\r\n"ana@example.test"\r\n\r\n ANA@example.test \r\nluc@example.test;Luc\r\nsans-arobase\r\nmoi@example.test\r\nnour@example.test;\r\ndéjà@example.test', { own: 'Moi@example.test', present: ['Déjà@example.test'] }),
    [[2, 'ana@example.test', 'ok'], [4, 'ANA@example.test', 'double'], [5, 'luc@example.test ; Luc', 'columns'], [6, 'sans-arobase', 'invalid'],
      [7, 'moi@example.test', 'self'], [8, 'nour@example.test', 'ok'], [9, 'déjà@example.test', 'present']]);
  assert.deepEqual(read('ana@example.test\nluc@example.test'), [[1, 'ana@example.test', 'ok'], [2, 'luc@example.test', 'ok']], 'sans titre, la première ligne compte');
  assert.deepEqual(read('a@example.test, b@example.test')[0][2], 'columns');
  assert.equal(read(`${'x'.repeat(300)}@example.test`)[0][2], 'invalid');
  assert.deepEqual(read(''), []);
});

test('a list keeps the first fifty addresses', () => {
  const lines = read(Array.from({ length: mostListedAddresses + 2 }, (_, index) => `p${index}@example.test`).join('\n'));
  assert.equal(lines.filter(([, , state]) => state === 'ok').length, 50);
  assert.deepEqual(lines.slice(-2).map(([, , state]) => state), ['beyond', 'beyond']);
});
