import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receivedError, sentError } from '../../server/desk-work.mjs';
import { errorName, placeLost } from '../../server/error-name.mjs';
import { translated } from '../../server/postgres/refusals.mjs';

test('the log names what the operator can fix, and never the sentence of the database', () => {
  const full = translated({ code: '53100', message: 'could not extend file for personne@example.test: No space left on device' }, 'INSERT INTO users');
  assert.equal(errorName(full), 'ERR_SQLITE_ERROR PostgreSQL 53100 (disque plein)');
  // Un poste rend la même panne à travers son fil.
  assert.equal(errorName(receivedError(structuredClone(sentError(full)))), errorName(full));
  assert.equal(errorName(translated({ code: '42804', message: 'column "x"' })), 'ERR_SQLITE_ERROR PostgreSQL 42804');
  assert.equal(errorName(Object.assign(new Error('liaison'), { code: 'database_link_lost', postgres: 'liaison perdue' })), 'database_link_lost');
  assert.equal(errorName(new TypeError('personne@example.test')), 'TypeError');
});

test('disque plein, puis base qui ne redémarre plus : la cause reste dite, et s’oublie dix minutes après la dernière panne', () => {
  const full = translated({ code: '53100', message: 'x' }), lost = Object.assign(new Error('liaison'), { code: 'database_link_lost', postgres: 'liaison perdue' }), minute = 60_000;
  assert.equal(placeLost(lost, 0), false, 'une liaison perdue seule n’en dit rien');
  assert.equal(placeLost(new TypeError('x'), 0), false);
  assert.equal(placeLost(full, 0), true);
  assert.equal(placeLost(lost, 9 * minute), true);
  assert.equal(placeLost(lost, 18 * minute), true, 'chaque panne prolonge');
  assert.equal(placeLost(new TypeError('x'), 18 * minute), false);
  assert.equal(placeLost(lost, 29 * minute), false);
});
