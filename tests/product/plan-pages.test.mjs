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

test('ce qui est rangé dans une zone écartée ne sort pas non plus, et un plan sans zone garde toutes ses étapes', () => {
  const inside = zone('b1', 520, { w: 100, h: 100, frameParentId: 'b' });
  const deep = { ...note, id: 'profond', x: 530, frameParentId: 'b1' };
  assert.deepEqual(planPages([a, b, inside, deep, note], [a], ['b1', 'profond', 'note', 'a'].map(id => ({ id }))).map(({ id }) => id), ['note', 'a']);
  assert.deepEqual(planPages([a, b, inside, deep], [a, b], ['b1', 'a'].map(id => ({ id }))).map(({ id }) => id), ['b1', 'a', 'b']);
  const notes = Array.from({ length: 31 }, (_, index) => ({ ...note, id: `n${index}` }));
  assert.equal(planPages(notes, [], notes, { limit: 30 }).length, 31, 'la limite se dit, au lieu d’un tableau sans zone');
});

test('une page hors du canevas ne compte pas dans la limite, et une page à cheval s’arrête au bord', () => {
  const zone = (id, x) => ({ id, type: 'frame', text: id, x, y: 0, w: 100, h: 100 });
  const zones = [zone('dedans', 0), zone('bord', 150), zone('dehors', 900)];
  const seul = { id: 'seul', type: 'sticky', text: 'seul', x: 50, y: 50, w: 20, h: 20 };
  const shown = ({ x, y, w, h }) => x >= 200 ? undefined : { x, y, w: Math.min(w, 200 - x), h };
  const pages = planPages([...zones, seul], zones, [{ id: 'seul' }, ...zones], { limit: 3, shown });
  assert.deepEqual(pages.map(({ id }) => id), ['seul', 'dedans', 'bord']);
  assert.equal(pages[2].w, 50);
});
