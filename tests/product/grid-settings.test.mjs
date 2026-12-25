import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultGridPreferences, readGridPreferences, saveGridPreferences, snapGridMove, snapGridPoint, visibleGridSpacing } from '../../src/grid-settings.ts';

function useWindow(t, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
}

test('grid preferences are isolated per account and durable settings contain only validated fields', t => {
  const entries = new Map();
  useWindow(t, { localStorage: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  } });
  const defaults = { style: 'dots', snap: false, align: true };
  assert.deepEqual(defaultGridPreferences, defaults);
  assert.deepEqual(readGridPreferences('a'), defaults);
  assert.notEqual(readGridPreferences('a'), defaultGridPreferences);
  saveGridPreferences('a', { style: 'lines', snap: true, align: true, extra: 'ignored' });
  saveGridPreferences('b', { style: 'none', snap: false });
  assert.deepEqual(readGridPreferences('a'), { style: 'lines', snap: true, align: true });
  assert.deepEqual(readGridPreferences('b'), { style: 'none', snap: false, align: true });
  assert.deepEqual(readGridPreferences('c'), defaults);
  assert.deepEqual(JSON.parse(entries.get('canevif.grid-preferences.v2:a')), { style: 'lines', snap: true, align: true });
  saveGridPreferences('', { style: 'none', snap: true });
  assert.equal(entries.size, 2);
  assert.deepEqual(readGridPreferences(''), defaults);

  for (const raw of ['{', 'null', '[]', '{"style":"hidden","snap":true}', '{"style":"lines","snap":"true"}']) {
    entries.set('canevif.grid-preferences.v2:a', raw);
    assert.deepEqual(readGridPreferences('a'), defaults);
  }
  saveGridPreferences('a', { style: 'invalid', snap: true });
  assert.deepEqual(JSON.parse(entries.get('canevif.grid-preferences.v2:a')), defaults);
  assert.deepEqual(readGridPreferences('b'), { style: 'none', snap: false, align: true });
});

test('guides come back for accounts whose earlier settings turned them off, and a later choice holds', t => {
  const entries = new Map([['canevif.grid-preferences.v1:a', JSON.stringify({ style: 'lines', snap: true, align: false })]]);
  useWindow(t, { localStorage: { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) } });
  assert.deepEqual(readGridPreferences('a'), { style: 'lines', snap: true, align: true });
  saveGridPreferences('a', { style: 'lines', snap: true, align: false });
  assert.deepEqual(readGridPreferences('a'), { style: 'lines', snap: true, align: false });
});

test('grid preferences tolerate denied storage access', t => {
  useWindow(t, { get localStorage() { throw new Error('Storage access denied'); } });
  assert.deepEqual(readGridPreferences('a'), defaultGridPreferences);
  assert.doesNotThrow(() => saveGridPreferences('a', { style: 'lines', snap: true }));
});

test('grid preference writes tolerate storage quota errors', t => {
  useWindow(t, { localStorage: {
    getItem: () => '{"style":"none","snap":true}',
    setItem() { throw new Error('Storage quota exceeded'); },
  } });
  assert.doesNotThrow(() => saveGridPreferences('a', { style: 'lines', snap: false }));
  assert.deepEqual(readGridPreferences('a'), { style: 'none', snap: true, align: true });
});

test('grid spacing is the smallest base-grid multiple with at least 19 visible pixels', () => {
  assert.equal(visibleGridSpacing(4), 24);
  assert.equal(visibleGridSpacing(19 / 24), 24);
  assert.equal(visibleGridSpacing(19 / 24 - Number.EPSILON), 48);
  assert.equal(visibleGridSpacing(.4), 48);
  assert.equal(visibleGridSpacing(.12), 192);
  assert.equal(visibleGridSpacing(2 ** -80), 24 * 2 ** 80);
  for (const zoom of [0, -1, Infinity, -Infinity, NaN, Number.MIN_VALUE]) assert.equal(visibleGridSpacing(zoom), 24);
});

test('points snap to the nearest grid intersection across negative coordinates', () => {
  assert.deepEqual(snapGridPoint({ x: -37, y: 38 }, 24), { x: -48, y: 48 });
  assert.deepEqual(snapGridPoint({ x: -13, y: 11 }, 24), { x: -24, y: 0 });
  assert.deepEqual(snapGridPoint({ x: -12, y: 12 }, 24), { x: 0, y: 24 });
  assert.deepEqual(snapGridPoint({ x: -24, y: 48 }, 24), { x: -24, y: 48 });
  const proposed = { x: 21, y: -61 };
  for (const spacing of [0, -24, NaN, Infinity, Number.MIN_VALUE]) assert.deepEqual(snapGridPoint(proposed, spacing), proposed);
});

test('drag snapping preserves the grab offset and relative offsets of selected objects', () => {
  const start = { x: 50, y: 50 };
  const origin = { x: 31, y: -31 };
  const sibling = { x: 54, y: -2 };
  const point = { x: 68, y: 41 };
  const adjusted = snapGridMove(point, start, origin, 24);
  assert.deepEqual(adjusted, { x: 67, y: 33 });
  const move = object => ({ x: object.x + adjusted.x - start.x, y: object.y + adjusted.y - start.y });
  const anchor = move(origin);
  const neighbor = move(sibling);
  assert.deepEqual(anchor, { x: 48, y: -48 });
  assert.deepEqual({ x: neighbor.x - anchor.x, y: neighbor.y - anchor.y }, { x: sibling.x - origin.x, y: sibling.y - origin.y });
  assert.deepEqual({ x: adjusted.x - anchor.x, y: adjusted.y - anchor.y }, { x: start.x - origin.x, y: start.y - origin.y });
  assert.deepEqual(snapGridMove(point, start, origin, 0), point);
  assert.deepEqual(snapGridMove(point, start, { x: Infinity, y: -31 }, 24), point);
});
