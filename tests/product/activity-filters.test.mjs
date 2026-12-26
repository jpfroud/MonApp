import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { activityAuthors, describedObjects, filterActivity, joinPages } = await import('../../src/activity-log/activity-filters.ts');
hook.deregister();

const entry = (revision, fields = {}) => ({ revision, kind: 'update', objectId: 'note', userId: 'aline', authorName: 'Aline', createdAt: '2026-12-23T10:00:00.000Z', ...fields });

test('the filters combine a person and a type, and keep the type of what has disappeared', () => {
  const entries = [
    entry(5, { kind: 'delete', objectId: 'noeud', object: { type: 'rect', shape: 'rounded-rectangle', mindMap: true } }),
    entry(4, { userId: null, authorName: 'Anonyme' }),
    entry(3, { userId: 'nour', authorName: 'Nour', objectId: 'forme' }),
    entry(2),
    entry(1, { objectId: 'inconnu' }),
  ];
  assert.deepEqual(activityAuthors(entries).map(({ name }) => name), ['Aline', 'Anonyme', 'Nour']);
  const known = describedObjects(entries);
  const objectOf = id => ({ note: { type: 'sticky' }, forme: { type: 'rect' } })[id] ?? known.get(id);
  const revisions = filter => filterActivity(entries, { author: '', kind: '', ...filter }, objectOf).map(({ revision }) => revision);
  assert.deepEqual(revisions({}), [5, 4, 3, 2, 1]);
  assert.deepEqual(revisions({ author: 'aline' }), [5, 2, 1]);
  assert.deepEqual(revisions({ author: ':Anonyme' }), [4]);
  assert.deepEqual(revisions({ kind: 'mindMap' }), [5]);
  assert.deepEqual(revisions({ kind: 'sticky', author: 'aline' }), [2]);
  assert.deepEqual(revisions({ kind: 'shape' }), [3]);
});

test('a refreshed first page joins the older ones without a hole nor a repetition', () => {
  const older = [entry(4), entry(3), entry(2)];
  const revisions = page => joinPages(page, older)?.map(({ revision }) => revision);
  assert.deepEqual(revisions({ history: [entry(6), entry(5), entry(4), entry(3)], more: true }), [6, 5, 4, 3, 2]);
  assert.deepEqual(revisions({ history: [entry(6), entry(5)], more: true }), [6, 5, 4, 3, 2]);
  assert.equal(revisions({ history: [entry(9), entry(8)], more: true }), undefined);
  assert.deepEqual(revisions({ history: [entry(9), entry(8)] }), [9, 8, 4, 3, 2]);
});
