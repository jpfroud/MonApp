import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncedCopyLeaseDuration } from '../../src/synced-copy-lease.ts';

test('protected projection and navigation display budgets never outlive a reported lease', () => {
  const limit = 6_500;
  const header = 'X-Canevif-View-Lease-Ms';
  assert.equal(syncedCopyLeaseDuration(new Headers(), limit), limit);
  assert.equal(syncedCopyLeaseDuration(new Headers({ [header]: '3' }), limit), 3);
  assert.equal(syncedCopyLeaseDuration(new Headers({ [header]: '86400000' }), limit), limit);
  for (const value of ['0', '00', '6.5', '-1', '+1', '120, 600', '1234567890123456']) {
    assert.equal(syncedCopyLeaseDuration(new Headers({ [header]: value }), limit), 0);
  }
});
