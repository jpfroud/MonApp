import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openScratchDatabase } from '../../server/database.mjs';
import { facilitatorLockTargetSql, facilitatorLockV1, facilitatorLockV2, facilitatorLockV3, isFacilitatorLockTarget } from '../../server/facilitator-lock-contract.mjs';

test('the v1 and v2 target definitions agree on eligible locked shapes in JavaScript and SQL', () => {
  using db = openScratchDatabase();
  for (const contract of [facilitatorLockV1, facilitatorLockV2]) {
    const target = db.prepare(`SELECT (${facilitatorLockTargetSql('payload', contract)}) IS 1 AS accepted FROM (SELECT ? AS payload)`);
    for (const type of ['sticky', 'text', 'ellipse', 'rect', 'frame']) {
      for (const location of [{}, { groupId: null, frameParentId: null }, { groupId: 'group' }, { frameParentId: 'frame' }]) {
        for (const locked of [true, false, undefined, null, 1]) {
          const object = { type, ...location, locked };
          assert.equal(Boolean(target.get(JSON.stringify(object)).accepted),
            isFacilitatorLockTarget(object, contract) && locked === true);
        }
      }
    }
  }
});

test('the v3 SQL target widens only autonomous native rectangles and preserves historical v2 claims', () => {
  using db = openScratchDatabase();
  const accepted = contract => db.prepare(`SELECT (${facilitatorLockTargetSql('payload', contract)}) IS 1 AS accepted FROM (SELECT ? AS payload)`);
  const v2 = accepted(facilitatorLockV2);
  const v3 = accepted(facilitatorLockV3);
  const rectangle = { type: 'rect', locked: true, x: 0, y: 0, w: 200, h: 120 };
  const cases = [
    [rectangle, true], [{ ...rectangle, shape: 'diamond', opacity: .5 }, true],
    [{ ...rectangle, groupId: 'group' }, false], [{ ...rectangle, frameParentId: 'frame' }, false],
    [{ ...rectangle, mindMapParentId: null }, false], [{ ...rectangle, mindMapParentId: 'root' }, false],
    [{ ...rectangle, prototypeTargetId: 'frame' }, false], [{ ...rectangle, prototypeBranch: {} }, false],
    [{ ...rectangle, prototypeControl: {} }, false], [{ ...rectangle, opacity: 0 }, false],
    [{ ...rectangle, w: 0 }, false], [{ ...rectangle, h: -1 }, false], [{ ...rectangle, w: '12' }, false],
    [{ ...rectangle, h: 1e7 }, false], [{ ...rectangle, type: 'card' }, false], [{ ...rectangle, locked: false }, false],
  ];
  for (const [object, expected] of cases) {
    assert.equal(Boolean(v3.get(JSON.stringify(object)).accepted), expected);
    assert.equal(isFacilitatorLockTarget(object, facilitatorLockV3) && object.locked === true, expected);
    assert.equal(Boolean(v2.get(JSON.stringify(object)).accepted), false);
  }
  for (const type of ['sticky', 'text', 'ellipse']) {
    for (const fields of [{}, { opacity: 0 }, { mindMapParentId: 'root' }, { prototypeTargetId: 'frame' }, { groupId: 'group' }]) {
      const object = { type, locked: true, ...fields };
      assert.equal(Boolean(v3.get(JSON.stringify(object)).accepted), Boolean(v2.get(JSON.stringify(object)).accepted));
      assert.equal(isFacilitatorLockTarget(object, facilitatorLockV3), isFacilitatorLockTarget(object, facilitatorLockV2));
    }
  }
});
