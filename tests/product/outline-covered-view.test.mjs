import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sources = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sources) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { coveredView, slipsUnderCover, underCover, withoutCovered } = await import('../../src/outline/covers.ts');
const { areaLayoutPlaces, areaLayoutPlan } = await import('../../src/area-layout.ts');
hook.deregister();
const { newFrameStyle } = await import('../../server/frame-appearance.mjs');
const { concealCovered } = await import('../../server/outline-covered-view.mjs');

const item = (id, type, x, y, w, h, fields = {}) => ({ id, type, x, y, w, h, ...fields });
const area = item('zone', 'frame', 0, 0, 400, 300);
const inner = item('sous-zone', 'frame', 20, 20, 150, 100, { frameParentId: 'zone' });
const deep = item('fond', 'sticky', 30, 30, 40, 40, { frameParentId: 'sous-zone' });
const dropped = item('posé', 'text', 300, 200, 60, 40);
const crossing = item('à cheval', 'sticky', 380, 250, 100, 100);
const away = item('ailleurs', 'sticky', 600, 0, 100, 100);
const turned = item('tournée', 'rect', 350, 10, 45, 280, { rotation: 45, rotationActive: true });
const line = item('liaison', 'connector', 60, 60, 600, 10, { fromId: 'fond', toId: 'ailleurs' });
const free = item('trait', 'connector', 500, 200, 80, 10, { fromId: 'ailleurs' });
const board = [area, inner, deep, dropped, crossing, away, turned, line, free];
const ids = objects => objects.map(object => object.id);

test('une zone masquée cache tout son contenu et les liaisons qui y mènent, rien d’autre', () => {
  const { hidden, panels } = coveredView(board, [{ id: 'zone', generation: 0 }]);
  assert.deepEqual([...hidden].sort(), ['fond', 'liaison', 'posé', 'sous-zone', 'zone']);
  assert.deepEqual(ids(panels), ['zone']);
  // Un objet à cheval, même tourné, reste visible : le cache ne dépasse jamais de la zone.
  assert.deepEqual(ids(withoutCovered(board, hidden)), ['à cheval', 'ailleurs', 'tournée', 'trait']);
});

test('seule une liaison se cache avec ses bouts : un post-it qui nomme une étape masquée reste en vue', () => {
  const scene = [area, inner, deep, { ...away, fromId: 'zone', toId: 'fond' }];
  // Les lecteurs n’apprennent pas pour autant ce qu’il nomme.
  assert.deepEqual(concealCovered(scene, [{ id: 'zone', generation: 0 }]).objects.slice(1), [away]);
});

test('révéler une zone laisse sa sous-zone masquée, et un seul cache s’affiche tant que les deux le sont', () => {
  const both = [{ id: 'zone', generation: 0 }, { id: 'sous-zone', generation: 0 }];
  assert.deepEqual(ids(coveredView(board, both).panels), ['zone']);
  const { hidden, panels } = coveredView(board, both.slice(1));
  assert.deepEqual([...hidden].sort(), ['fond', 'liaison', 'sous-zone']);
  assert.deepEqual(ids(panels), ['sous-zone']);
});

test('une étape masquée cache aussi ce qui est posé en entier sur elle, avec ses liaisons, mais pas ce qui en dépasse', () => {
  const image = item('image', 'image', 0, 0, 300, 200);
  const caption = item('légende', 'text', 20, 160, 200, 30);
  const overflowing = item('débord', 'text', 200, 160, 200, 30);
  const link = item('lien', 'connector', 220, 170, 600, 10, { fromId: 'légende', toId: 'ailleurs' });
  const { hidden, panels } = coveredView([image, caption, overflowing, link, away], [{ id: 'image', generation: 0 }]);
  assert.deepEqual([...hidden].sort(), ['image', 'lien', 'légende']);
  assert.deepEqual(ids(panels), ['image']);
});

test('deux étapes masquées à la même place, ou une zone et sa sous-zone de même taille, gardent un rideau', () => {
  const twins = [item('a', 'sticky', 0, 0, 100, 100), item('b', 'sticky', 0, 0, 100, 100)];
  assert.deepEqual(ids(coveredView(twins, twins.map(({ id }) => ({ id, generation: 0 }))).panels), ['a']);
  const nestedTwins = [item('dedans', 'frame', 0, 0, 100, 100, { frameParentId: 'dehors' }), item('dehors', 'frame', 0, 0, 100, 100)];
  assert.deepEqual(ids(coveredView(nestedTwins, nestedTwins.map(({ id }) => ({ id, generation: 0 }))).panels), ['dehors']);
});

test('ce qui touche le bord d’une étape reste caché quand on les déplace ensemble, malgré l’arrondi', () => {
  const [step, edge] = [item('étape', 'rect', 0.1, 0, 341.7, 200), item('bord', 'text', 0.1 + 341.7 - 100.2, 0, 100.2, 20)];
  const right = ({ x, w }) => x + w;
  assert.ok(right(edge) <= right(step));
  const moved = [step, edge].map(object => ({ ...object, x: object.x + 10.1 }));
  assert.ok(right(moved[1]) > right(moved[0]), 'l’arrondi sépare les deux bords');
  for (const objects of [[step, edge], moved]) assert.deepEqual([...coveredView(objects, [{ id: 'étape', generation: 0 }]).hidden], ['étape', 'bord']);
  // Un vrai débord, même mince, reste visible.
  const over = [moved[0], { ...moved[1], x: moved[1].x + 0.01 }];
  assert.deepEqual([...coveredView(over, [{ id: 'étape', generation: 0 }]).hidden], ['étape']);
  // Deux étapes confondues à l’arrondi près gardent un seul rideau.
  const twins = [moved[0], { ...moved[0], id: 'jumelle', x: moved[0].x + 1e-9 }];
  assert.deepEqual(ids(coveredView(twins, twins.map(({ id }) => ({ id, generation: 0 }))).panels), ['étape']);
});

test('le rideau d’une grille neuve couvre aussi son titre, et ce qui est posé dessus', () => {
  // Elle commence à ses post-it, en 100 ; son titre se lit au-dessus, à partir de 36.
  const grid = item('grille', 'frame', 0, 100, 400, 200, { text: 'Budget', ...newFrameStyle, gridArea: { version: 1, noteIds: [] } });
  const [onTitle, across, above] = [item('sur le titre', 'text', 20, 50, 100, 30), item('à cheval', 'text', 20, 80, 100, 60), item('au-dessus', 'text', 20, 0, 100, 60)];
  const cover = step => [{ id: step.id, generation: 0 }];
  const scene = [grid, onTitle, across, above];
  const { hidden, panels } = coveredView(scene, cover(grid));
  assert.deepEqual([...hidden], ['grille', 'sur le titre', 'à cheval']);
  assert.deepEqual(concealCovered(scene, cover(grid)).objects.map(({ id, x, y, w, h }) => [id, x, y, w, h]), [['_step-1', 0, 36, 400, 264], ['au-dessus', 20, 0, 100, 60]]);
  assert.equal(underCover(panels, { x: 20, y: 50, w: 60, h: 30 }), true);
  assert.equal(underCover(panels, { x: 20, y: 0, w: 60, h: 30 }), false);
  // Titre masqué, ou resté au-dessus d’une grille d’avant : le rideau s’arrête aux post-it.
  for (const other of [{ ...grid, frameTitleHidden: true }, { ...grid, shape: undefined }]) {
    assert.deepEqual([...coveredView([other, onTitle, across, above], cover(grid)).hidden], ['grille']);
  }
});

test('un post-it masqué ne cache que lui, et rien ne change sans cache', () => {
  assert.deepEqual([...coveredView(board, [{ id: 'ailleurs', generation: 0 }]).hidden].sort(), ['ailleurs', 'liaison', 'trait']);
  for (const covers of [undefined, [], [{ id: 'supprimé', generation: 0 }]]) {
    const { hidden, panels } = coveredView(board, covers);
    assert.equal(hidden.size + panels.length, 0);
    assert.equal(withoutCovered(board, hidden), board);
  }
});

test('une vue publique remplace l’étape masquée par une zone neutre et ne transmet rien de son contenu', () => {
  const step = { ...turned, id: 'étape', x: 900, text: 'Réponse secrète' };
  const secret = [{ ...area, text: 'Budget secret', linkUrl: 'https://exemple.test/secret' }, ...board.slice(1), step];
  const { objects, hidden } = concealCovered(secret, [{ id: 'zone', generation: 0 }, { id: 'étape', generation: 0 }]);
  assert.deepEqual(ids(objects), ['_step-1', 'à cheval', 'ailleurs', 'tournée', 'trait', '_step-2'], 'l’identifiant masqué ne sort pas non plus');
  assert.deepEqual(objects[0], { id: '_step-1', type: 'frame', x: 0, y: 0, w: 400, h: 300, text: 'Étape masquée', fill: '#dde6eb', stroke: '#a9bac5' });
  assert.deepEqual([objects[5].type, objects[5].text], ['frame', 'Étape masquée']);
  assert.ok(objects[5].x < step.x && objects[5].w > step.w, 'la zone neutre couvre aussi un objet tourné');
  assert.equal(JSON.stringify(objects).includes('secr'), false);
  assert.equal(hidden.has('fond'), true);
  assert.equal(concealCovered(secret, []).objects, secret);
});

test('un objet visible ne nomme aucun objet masqué', () => {
  const secret = item('secret', 'sticky', 100, 100, 80, 80);
  const other = item('autre', 'sticky', 900, 0, 80, 80);
  const linked = [
    item('miroir', 'card', 600, 0, 80, 80, { cardMirrorOf: 'secret' }),
    item('bouton', 'rect', 600, 100, 80, 80, { prototypeTargetId: 'zone' }),
    item('question', 'rect', 600, 200, 80, 80, { prototypeBranch: { yesId: 'autre', noId: 'zone' } }),
    item('grille', 'frame', 600, 300, 200, 200, { gridArea: { columns: 2, noteIds: ['secret', 'autre'] } }),
    item('branche', 'mind', 600, 600, 80, 40, { mindMapParentId: 'secret', mindMapBranchStyle: 'curve' }),
    item('renvoi', 'connector', 600, 700, 80, 10, { fromId: 'fil', toId: 'autre' }),
  ];
  const wire = item('fil', 'connector', 600, 650, 80, 10, { toId: 'secret' });
  const kept = [item('lien', 'rect', 900, 100, 80, 80, { prototypeTargetId: 'autre' }), item('feuille', 'mind', 900, 200, 80, 40, { mindMapParentId: 'branche' })];
  const { objects, hidden } = concealCovered([area, secret, other, wire, ...linked, ...kept], [{ id: 'zone', generation: 0 }]);
  assert.deepEqual([...hidden], ['zone', 'secret', 'fil']);
  const sent = new Map(objects.map(object => [object.id, object]));
  assert.equal(/"(zone|secret|fil)"/u.test(JSON.stringify(objects)), false);
  assert.deepEqual(['cardMirrorOf', 'prototypeTargetId', 'prototypeBranch'].filter(field => objects.some(object => object.id !== 'lien' && field in object)), []);
  assert.deepEqual([sent.get('grille').gridArea, sent.get('branche').mindMapParentId], [{ columns: 2, noteIds: ['autre'] }, null]);
  assert.deepEqual([sent.get('renvoi').fromId, sent.get('renvoi').toId], [undefined, 'autre']);
  for (const object of kept) assert.deepEqual(sent.get(object.id), object);
  assert.deepEqual(linked[3].gridArea.noteIds, ['secret', 'autre'], 'la scène d’origine reste intacte');
});

test('un objet naît sous un cache quand son centre y tombe', () => {
  assert.equal(underCover([area], item('neuf', 'sticky', 350, 250, 80, 80)), true);
  assert.equal(underCover([area], item('neuf', 'sticky', 380, 250, 80, 80)), false);
  assert.equal(underCover([], away), false);
});

test('un objet visible ne glisse pas sous un cache ; une étape masquée, elle, se déplace avec ce qu’elle cache', () => {
  const secret = item('secret', 'sticky', 1000, 0, 200, 200);
  const objects = [...board, secret];
  const slips = (moves, panels = [area, secret]) => slipsUnderCover(objects, panels, new Map(Object.entries(moves)));
  assert.equal(slips({ ailleurs: { x: 1050, y: 50 } }), true);
  assert.equal(slips({ ailleurs: { x: 1150, y: 50 } }), false, 'un objet qui dépasse du cache reste visible');
  assert.equal(slips({ ailleurs: { x: 1050 } }), true);
  assert.equal(slips({ 'à cheval': { w: 10, h: 10 } }), true, 'réduit, il tient tout entier sous le cache');
  assert.equal(slips({ ailleurs: { frameParentId: 'zone' } }), true);
  assert.equal(slips({ ailleurs: { x: 700, frameParentId: null } }), false);
  assert.equal(slips({ ailleurs: { text: 'réécrit' } }), false);
  // L’étape masquée passe par-dessus un objet, ou son contenu bouge sous elle : personne ne glisse rien.
  assert.equal(slips({ secret: { x: 580, y: -20 } }), false);
  assert.equal(slips({ zone: { x: 500 }, fond: { x: 530 }, 'sous-zone': { x: 520 } }), false);
  assert.equal(slips({ ailleurs: { x: 1050, y: 50 } }, []), false);
});

const step = (type, x, y, w, h) => ({ id: 'step', type, x, y, w, h, text: '' });

test('une zone mise en grille ne range pas ses post-it sous un cache', () => {
  // Alignés, les deux post-it passeraient l’un à côté de l’autre : le second finirait sur l’image masquée.
  const session = item('séance', 'frame', 0, 0, 400, 300);
  const [first, second] = [item('un', 'sticky', 20, 20, 100, 100, { frameParentId: 'séance' }), item('deux', 'sticky', 20, 160, 100, 100, { frameParentId: 'séance' })];
  const image = item('image', 'image', 140, 10, 130, 130);
  const scene = new Map([session, first, second].map(object => [object.id, object]));
  const places = areaLayoutPlaces(areaLayoutPlan(scene, 1, 'séance'), scene);
  assert.deepEqual([places.get('un'), places.get('deux')], [{ x: 20, y: 20 }, { x: 144, y: 20 }]);
  for (const [x, slips] of [[140, true], [700, false]]) {
    const step = { ...image, x };
    assert.equal(slipsUnderCover([...scene.values(), step], [step], places), slips);
  }
  // Redevenue libre, la zone garde ses post-it où ils sont.
  const grid = new Map([...scene, ['séance', { ...session, gridArea: { version: 1, noteIds: ['un', 'deux'] } }]]);
  assert.equal(areaLayoutPlaces(areaLayoutPlan(grid, 1, 'séance'), grid).size, 0);
});

test('what would be born invisible is refused, and a larger object around a small curtain is not', () => {
  const note = step('sticky', 0, 0, 140, 140);
  assert.equal(underCover([note], { x: -14, y: -14, w: 168, h: 168 }), true);
  assert.equal(underCover([note], { x: 60, y: 0, w: 140, h: 140 }), true);
  assert.equal(underCover([note], { x: 80, y: 0, w: 140, h: 140 }), false);
  assert.equal(underCover([note], { x: -140, y: -80, w: 420, h: 300 }), false);
  // Un trait à plat ou tracé à rebours se juge sur sa longueur.
  assert.equal(underCover([note], { x: 20, y: 70, w: 100, h: 0 }), true);
  assert.equal(underCover([note], { x: 120, y: 70, w: -100, h: 0 }), true);
  assert.equal(underCover([note], { x: 100, y: 70, w: 400, h: 0 }), false);
  assert.equal(underCover([], { x: 0, y: 0, w: 10, h: 10 }), false);

  const area = step('frame', 0, 0, 400, 300);
  assert.equal(underCover([area], { x: 395, y: 295, w: 8, h: 8 }), true);
  assert.equal(underCover([area], { x: 340, y: 240, w: 100, h: 100 }), true);
  assert.equal(underCover([area], { x: 380, y: 240, w: 100, h: 100 }), false);
});
