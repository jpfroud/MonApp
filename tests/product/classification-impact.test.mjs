import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classificationImpact } from '../../server/classification-impact.mjs';

const level = (id, fields = {}) => ({ id, name: id, description: '', color: 'neutral', guidelineUrl: null, ...fields });
const catalog = (labels, defaultId = null) => ({ labels, defaultId });
const state = (published, draft) => ({ version: 5, publishedVersion: 2, published, draft });
const unused = { active: 0, recoverable: 0, spaces: 0 };

test('a missing or identical draft produces no effective publication impact', () => {
  const published = catalog([level('equipe')], 'equipe');
  const counts = new Map([['orphelin', { spaces: 1 }]]);
  const expected = { version: 5, publishedVersion: 2, hasDraft: false, defaultChange: null, rows: [], blocked: false };
  assert.deepEqual(classificationImpact(state(published, null), counts), expected);
  assert.deepEqual(classificationImpact(state(published, structuredClone(published)), counts), { ...expected, hasDraft: true });
});

test('diff order and row descriptors are stable without leaking catalog details or usage metadata', () => {
  const internal = level('interne', { name: 'Interne', color: 'blue' });
  const restricted = level('restreint', { name: 'Restreint', color: 'red' });
  const revised = level('restreint', {
    name: 'Accès restreint', description: 'Nouveau guide interne', color: 'violet', guidelineUrl: 'https://example.test/guide',
  });
  const published = catalog([internal, restricted], 'interne');
  const draft = catalog([revised, internal, level('public')], 'restreint');
  const input = state(published, draft);
  const original = structuredClone(input);
  const counts = new Map([['restreint', { active: 3, recoverable: 7, spaces: 2, boardNames: ['Tableau secret'] }]]);
  const result = classificationImpact(input, counts);
  assert.deepEqual(input, original);
  assert.deepEqual(result.defaultChange, {
    previous: { id: 'interne', name: 'Interne', color: 'blue', rank: 1 },
    next: { id: 'restreint', name: 'Accès restreint', color: 'violet', rank: 1 },
  });
  assert.deepEqual(result.rows, [
    { id: 'restreint', previous: { id: 'restreint', name: 'Restreint', color: 'red', rank: 2 }, next: result.defaultChange.next,
      changes: ['name', 'description', 'color', 'guide', 'rank'], counts: { active: 3, recoverable: 7, spaces: 2 }, blocked: false },
    { id: 'interne', previous: result.defaultChange.previous, next: { id: 'interne', name: 'Interne', color: 'blue', rank: 2 },
      changes: ['rank'], counts: unused, blocked: false },
    { id: 'public', previous: null, next: { id: 'public', name: 'public', color: 'neutral', rank: 3 },
      changes: ['added'], counts: unused, blocked: false },
  ]);
  assert.equal(result.blocked, false);
});

test('removal distinguishes active, recoverable and space references from unused levels', () => {
  const kept = level('garde');
  const ids = ['actif', 'recuperable', 'espace', 'libre'];
  const published = catalog([kept, ...ids.map(id => level(id))]);
  const draft = catalog([kept]);
  const counts = new Map([['actif', { active: 2 }], ['recuperable', { recoverable: 1 }], ['espace', { spaces: 3 }]]);
  const result = classificationImpact(state(published, draft), counts);
  assert.equal(result.defaultChange, null);
  assert.equal(result.blocked, true);
  assert.deepEqual(result.rows.map(({ id, changes, counts, blocked }) => ({ id, changes, counts, blocked })), [
    { id: 'actif', changes: ['removed'], counts: { ...unused, active: 2 }, blocked: true },
    { id: 'recuperable', changes: ['removed'], counts: { ...unused, recoverable: 1 }, blocked: true },
    { id: 'espace', changes: ['removed'], counts: { ...unused, spaces: 3 }, blocked: true },
    { id: 'libre', changes: ['removed'], counts: unused, blocked: false },
  ]);
});

test('a referenced orphan is explicit even when absent from both catalogs', () => {
  const retained = level('courant');
  const published = catalog([retained]);
  const absent = catalog([retained], 'courant');
  const restored = catalog([retained, level('ancien')], 'courant');
  const counts = new Map([['z-ancien', { spaces: 2 }], ['ancien', { spaces: 1 }], ['sans-usage', unused]]);
  const absentImpact = classificationImpact(state(published, absent), counts);
  assert.deepEqual(absentImpact.defaultChange, { previous: null, next: { id: 'courant', name: 'courant', color: 'neutral', rank: 1 } });
  assert.equal(absentImpact.blocked, true);
  assert.deepEqual(absentImpact.rows, [
    { id: 'ancien', previous: null, next: null, changes: ['orphaned'], counts: { ...unused, spaces: 1 }, blocked: true },
    { id: 'z-ancien', previous: null, next: null, changes: ['orphaned'], counts: { ...unused, spaces: 2 }, blocked: true },
  ]);
  const restoredImpact = classificationImpact(state(published, restored), counts);
  assert.equal(restoredImpact.blocked, true);
  assert.deepEqual(restoredImpact.rows.map(({ id, changes, blocked }) => [id, changes, blocked]), [
    ['ancien', ['added'], true], ['z-ancien', ['orphaned'], true],
  ]);
});
