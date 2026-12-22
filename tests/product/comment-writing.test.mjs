import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutCommentPins } from '../../src/board-panels/comment-pin-layout.ts';

test('hundreds of crowded pins keep a bounded search, all shown inside the view', () => {
  const view = { width: 1440, height: 900, size: 36, spacing: 24 };
  const crowds = {
    'one object': index => ({ id: `pin-${index}`, box: { x: 600, y: 300, width: 160, height: 130 } }),
    'one point': index => ({ id: `pin-${index}`, box: { x: 700, y: 400, width: 0, height: 0 } }),
    'a small area': index => ({ id: `pin-${index}`, box: { x: 500 + index * 37 % 200, y: 300 + index * 53 % 200, width: 160, height: 130 } }),
  };
  for (const [name, pinAt] of Object.entries(crowds)) {
    let searches = 0;
    const obstacles = Object.assign([], { find: () => { searches++; } });
    const spots = layoutCommentPins(Array.from({ length: 500 }, (_, index) => pinAt(index)), { ...view, obstacles });
    assert.equal(spots.size, 500, name);
    assert.ok(searches < 5_000, `${name}: ${searches} places searched, 24 for each pin would be 12,000`);
    for (const { x, y } of spots.values()) assert.ok(x >= 8 && y >= 8 && x <= view.width - 44 && y <= view.height - 44, name);
  }
});
