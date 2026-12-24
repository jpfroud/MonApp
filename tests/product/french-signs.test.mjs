import assert from 'node:assert/strict';
import test from 'node:test';
import { plainCanvasLines } from '../../src/plain-text-lines.ts';
import { withFixedSigns } from '../../src/french-signs.ts';
import { fittedShapeTextSize } from '../../src/shape-text-size.ts';
import { stickyTextLayout } from '../../src/sticky-text-layout.ts';

const lines = (text, width) => plainCanvasLines(text, { width, height: 1000 }, 10, value => value.length);

test('« ? », « ! », « : » et « ; » suivent leur mot à la ligne', () => {
  for (const sign of ['?', '!', ':', ';', '?!']) assert.deepEqual(lines(`On y va ${sign}`, 8), ['On y', `va ${sign}`]);
  assert.deepEqual(lines('Budget : à revoir', 6), ['Budget', ': à', 'revoir'], 'sans place pour les deux, le mot reste entier');
  assert.deepEqual(lines('Budget : à revoir', 8), ['Budget :', 'à revoir']);
  assert.deepEqual(lines('On y va ? Oui ! Non', 8), ['On y', 'va ?', 'Oui !', 'Non']);
});

test('les autres coupures ne changent pas', () => {
  assert.deepEqual(lines('un deux :) trois', 7), ['un deux', ':)', 'trois']);
  assert.deepEqual(lines('? seul', 5), ['?', 'seul']);
  assert.deepEqual(lines('un  !', 3), ['un', '!']);
});

test('un post-it garde aussi le signe avec son mot, sans couper le mot', () => {
  const note = (text, w = 200) => stickyTextLayout({ id: text + w, type: 'sticky', x: 0, y: 0, w, h: 200, text, fontSize: 30 }).lines;
  for (let w = 230; w < 420; w += 6) for (const line of note('Que faut-il décider maintenant ? Avancer ! Pourquoi : ceci', w)) assert.doesNotMatch(line, /^[?!:;]/u);
});

test('en taille « Auto », le texte rétrécit un peu plutôt que de laisser le signe seul', () => {
  const box = { type: 'sticky', x: 0, y: 0, w: 200, h: 200, text: 'Fonctionnement ?' };
  const { lines, size } = stickyTextLayout({ ...box, id: 'auto' });
  assert.deepEqual(lines, ['Fonctionnement ?']);
  assert.ok(size >= 17, `${size}`);
  assert.ok(size < stickyTextLayout({ ...box, id: 'mot', text: 'Fonctionnement' }).size);
  const shape = text => fittedShapeTextSize({ id: text, type: 'rect', x: 0, y: 0, w: 160, h: 80, text }, 10);
  assert.ok(shape('Fonctionnement ?') < shape('Fonctionnement'));
  assert.ok(shape('Fonctionnement ?') >= 10);
});

test('la forme garde sa taille quand le mot et son signe tiennent', () => {
  const shape = text => fittedShapeTextSize({ id: text, type: 'rect', x: 0, y: 0, w: 120, h: 80, text }, 10);
  assert.equal(shape('Décision ?'), shape('Décision'));
  assert.ok(shape('Faut-il lancer la suite maintenant ? Oui !') >= 10);
});

test('dans PowerPoint, une espace insécable tient le signe', () => {
  assert.equal(withFixedSigns('Quand ? Oui !\nNote : a :) b'), 'Quand\u00a0? Oui\u00a0!\nNote\u00a0: a :) b');
});
