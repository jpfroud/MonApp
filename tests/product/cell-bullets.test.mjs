import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bulletTyped, nextBullet } from '../../src/table-cells/cell-bullets.ts';

const at = (value, start = value.length, end = start) => ({ value, selectionStart: start, selectionEnd: end });

test('« * » en début de ligne devient une puce, ailleurs il reste une étoile', () => {
  assert.deepEqual(bulletTyped(at('* ')), { value: '• ', caret: 2 });
  assert.deepEqual(bulletTyped(at('Courses\n* pain', 10)), { value: 'Courses\n• pain', caret: 10 });
  assert.equal(bulletTyped(at('2 * ')), undefined);
  assert.equal(bulletTyped(at('*')), undefined);
});

test('Entrée continue la liste, et la finit sur une puce vide', () => {
  assert.deepEqual(nextBullet(at('• pain')), { start: 6, end: 6, text: '\n• ' });
  assert.deepEqual(nextBullet(at('• pain\n• ')), { start: 7, end: 9, text: '' });
  assert.deepEqual(nextBullet(at('• pain et lait', 6, 9)), { start: 6, end: 9, text: '\n• ' });
  assert.equal(nextBullet(at('pain')), undefined);
  assert.equal(nextBullet(at('• pain', 0)), undefined);
});
