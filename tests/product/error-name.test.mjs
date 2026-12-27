import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receivedError, sentError } from '../../server/desk-work.mjs';
import { errorName } from '../../server/error-name.mjs';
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
