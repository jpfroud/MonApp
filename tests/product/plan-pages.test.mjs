import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inPlanOrder, planPages } from '../../src/board-export/plan-pages.ts';

const zone = (id, x, more) => ({ id, type: 'frame', text: `Zone ${id}`, x, y: 0, w: 400, h: 300, ...more });
const note = { id: 'note', type: 'sticky', text: 'Seul\nsuite', x: 2000, y: 50, w: 150, h: 150 };
const [a, b, c] = [zone('a', 0), zone('b', 500), zone('c', 1000)];

test('les pages suivent le plan, post-it isolé compris, puis viennent les zones qui n’y sont pas', () => {
  const pages = planPages([a, b, c, note], [a, b, c], [{ id: 'b' }, { id: 'note' }, { id: 'a', title: 'Accueil' }, { id: 'disparu' }, { id: 'b' }]);
  assert.deepEqual(pages.map(({ id, title }) => [id, title]), [['b', 'Zone b'], ['note', 'Seul'], ['a', 'Accueil'], ['c', 'Zone c']]);
  const { x, y, w, h } = pages[1];
  assert.ok(x < note.x && y < note.y && x + w > note.x + note.w && y + h > note.y + note.h, 'le post-it tient entier sur sa page');
});

test('sans plan, l’ordre des zones ne change pas', () => {
  assert.deepEqual(planPages([a, b, note], [b, a]).map(({ id }) => id), ['b', 'a']);
  assert.deepEqual(inPlanOrder([a, b, c], [{ id: 'c' }]).map(({ id }) => id), ['c', 'a', 'b']);
});

test('une zone écartée de la présentation ne revient pas par le plan, et un plan trop long laisse la place aux zones', () => {
  assert.deepEqual(planPages([a, b, c], [a, c], [{ id: 'b' }, { id: 'c' }]).map(({ id }) => id), ['c', 'a']);
  const notes = Array.from({ length: 30 }, (_, index) => ({ ...note, id: `n${index}` }));
  const steps = [...notes, b, a].map(({ id }) => ({ id }));
  assert.equal(planPages([a, b, c, ...notes], [a, b, c], steps, { limit: 40 }).length, 33);
  assert.deepEqual(planPages([a, b, c, ...notes], [a, b, c], steps, { limit: 30 }).map(({ id }) => id), ['b', 'a', 'c']);
});
