import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byPeriod } from '../../src/account/inbox-periods.ts';

test('the bell groups what it shows by today, a week, a month, then older, without an empty group', () => {
  const now = new Date(2026, 11, 25, 10), at = (month, day, hour = 12) => ({ createdAt: new Date(2026, month, day, hour).toISOString() });
  const groups = byPeriod([at(11, 25, 1), at(11, 24), at(11, 18, 0), at(11, 17, 23), at(10, 25, 0), at(10, 24, 23)], now);
  assert.deepEqual(groups.map(({ title, items }) => [title, items.length]), [['Aujourd’hui', 1], ['7 derniers jours', 2], ['30 derniers jours', 2], ['Plus ancien', 1]]);
  assert.deepEqual(byPeriod([at(10, 30)], now).map(({ title }) => title), ['30 derniers jours']);
});
