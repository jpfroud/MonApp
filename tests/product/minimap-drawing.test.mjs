import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { drawMiniature, miniatureArea } = await import('../../src/minimap-drawing.ts');
hook.deregister();

/** Contexte qui note chaque tracé peint : ses points, sa couleur, son trait et son opacité. */
function recorder() {
  const painted = [];
  let path = [];
  const context = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    beginPath: () => { path = []; },
    moveTo: (x, y) => path.push([x, y]), lineTo: (x, y) => path.push([x, y]), closePath() {},
    bezierCurveTo: (...values) => path.push(['curve', ...values]),
    rect: (x, y, w, h) => { path = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; },
    ellipse: (x, y, w, h) => { path = [['ellipse', x, y, w, h]]; },
    fill: () => painted.push({ kind: 'fill', path, color: context.fillStyle, alpha: context.globalAlpha }),
    stroke: () => painted.push({ kind: 'stroke', path, color: context.strokeStyle, width: context.lineWidth, alpha: context.globalAlpha }),
    fillRect: (x, y, w, h) => painted.push({ kind: 'bar', box: { x, y, w, h }, color: context.fillStyle, alpha: context.globalAlpha }),
    save: () => painted.push({ kind: 'save' }), restore: () => painted.push({ kind: 'restore' }),
    translate() {}, rotate: angle => painted.push({ kind: 'rotate', angle }),
  };
  return { context, painted };
}

function paint(objects, scale = 0.1, background) {
  const { context, painted } = recorder();
  drawMiniature(context, objects, scale, background);
  return painted;
}

const note = (id, x, y, color, extra) => ({ id, type: 'sticky', x, y, w: 160, h: 160, color, ...extra });

test('the miniature covers the content, and the edges of a bounded board', () => {
  assert.equal(miniatureArea([]), undefined);
  assert.deepEqual(miniatureArea([note('a', -100, 20), note('b', 400, 300)]), { x: -100, y: 20, width: 660, height: 440 });
  assert.deepEqual(miniatureArea([], { x: -500, y: -300, w: 1000, h: 600 }), { x: -500, y: -300, width: 1000, height: 600 });
  assert.deepEqual(miniatureArea([note('a', 480, 0)], { x: -500, y: -300, w: 1000, h: 600 }), { x: -500, y: -300, width: 1140, height: 600 });
  // Rien ne se voit au-delà des bords : ils sont toute l’étendue.
  assert.deepEqual(miniatureArea([note('a', 480, 0)], { x: -500, y: -300, w: 1000, h: 600 }, true), { x: -500, y: -300, width: 1000, height: 600 });
  // Une flèche tracée vers la gauche a une largeur négative.
  assert.deepEqual(miniatureArea([{ id: 'f', type: 'arrow', x: 100, y: 100, w: -300, h: 0 }]), { x: -200, y: 100, width: 300, height: 1 });
  // Une liaison attachée suit ses objets : sa propre position ne compte pas.
  assert.deepEqual(miniatureArea([note('a', 0, 0), { id: 'l', type: 'connector', x: 9000, y: 9000, w: 10, h: 10, fromId: 'a' }]),
    { x: 0, y: 0, width: 160, height: 160 });
  const turned = miniatureArea([{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 20, rotation: 90, rotationActive: true }]);
  assert.deepEqual(Object.values(turned).map(Math.round), [40, -40, 20, 100]);
});

test('every object keeps its place, its size and its colour', () => {
  const painted = paint([
    note('jaune', 0, 0, '#fff1a8'), note('rose', 400, 0, '#ffb3c1', { opacity: 0.5 }),
    { id: 'rond', type: 'ellipse', x: 0, y: 400, w: 200, h: 100, fill: '#2f9e5b', stroke: '#1c6338' },
    { id: 'losange', type: 'rect', shape: 'diamond', x: 300, y: 400, w: 200, h: 100, fill: '#ffe08a', stroke: '#33404b' },
  ]);
  const fills = painted.filter(({ kind }) => kind === 'fill');
  assert.deepEqual(fills.map(({ color, alpha }) => [color, alpha]), [['#fff1a8', 1], ['#ffb3c1', 0.5], ['#2f9e5b', 1], ['#ffe08a', 1]]);
  assert.deepEqual(fills[0].path, [[0, 0], [160, 0], [160, 160], [0, 160]]);
  assert.deepEqual(fills[2].path, [['ellipse', 100, 450, 100, 50]]);
  assert.deepEqual(fills[3].path, [[400, 400], [500, 450], [400, 500], [300, 450]]);
  assert.deepEqual(painted.filter(({ kind }) => kind === 'stroke').map(({ color }) => color), ['#1c6338', '#33404b']);
});

test('areas are painted first, with their outline, whatever the order received', () => {
  const area = { id: 'zone', type: 'frame', x: -20, y: -20, w: 600, h: 400 };
  const inner = { id: 'interieure', type: 'frame', x: 0, y: 0, w: 300, h: 300, frameParentId: 'zone', stroke: '#d9413b' };
  const painted = paint([note('a', 10, 10, '#fff1a8'), inner, area]);
  assert.deepEqual(painted.map(({ kind, color }) => [kind, color]), [
    ['fill', '#ffffffc9'], ['stroke', '#a3b1bf'], ['fill', '#ffffffc9'], ['stroke', '#d9413b'], ['fill', '#fff1a8'],
  ]);
});

test('links, drawings and words become thin lines that never vanish', () => {
  const scale = 0.02;
  const wave = Array.from({ length: 5000 }, (_, index) => ({ x: index, y: Math.sin(index / 50) * 40 }));
  const painted = paint([
    note('a', 0, 0, '#fff1a8'), note('b', 1000, 0, '#cfeee0'),
    { id: 'lien', type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: 'a', toId: 'b', stroke: '#d9413b', strokeWidth: 2 },
    { id: 'trait', type: 'pen', x: 0, y: 500, w: 5000, h: 80, points: wave, stroke: '#7b52d3', strokeWidth: 3 },
    { id: 'mots', type: 'text', x: 0, y: 900, w: 800, h: 80, text: 'Un titre\n\nPuis une phrase bien plus longue que la largeur du bloc, qui passe à la ligne une fois ou deux', textColor: '#8a1c1c' },
  ], scale);
  const [link, stroke] = painted.filter(({ kind }) => kind === 'stroke');
  assert.equal(link.color, '#d9413b');
  assert.deepEqual(link.path, [[80, 80], [1080, 80]]);
  assert.equal(stroke.color, '#7b52d3');
  assert.ok(stroke.path.length <= 26, `${stroke.path.length} points`);
  assert.deepEqual([stroke.path[0], stroke.path.at(-1)[0]], [[0, 500], 4999]);
  for (const line of [link, stroke]) assert.ok(line.width * scale >= 0.74, `${line.width * scale} px`);
  // Un objet absent de la carte garde ses liaisons : elles visent l’endroit où il se trouve.
  const { context, painted: linked } = recorder();
  const ends = [note('a', 0, 0, '#fff1a8'), note('loin', 1000, 0, '#cfeee0')];
  const wire = { id: 'lien', type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: 'a', toId: 'loin', stroke: '#d9413b', strokeWidth: 2 };
  drawMiniature(context, [ends[0], wire], scale, undefined, [...ends, wire]);
  assert.deepEqual(linked.find(({ kind }) => kind === 'stroke').path, [[80, 80], [1080, 80]]);
  const bars = painted.filter(({ kind }) => kind === 'bar');
  assert.ok(bars.length >= 3 && bars.every(({ color, box }) => color === '#8a1c1c' && box.w <= 800), JSON.stringify(bars));
  assert.ok(bars.every(({ box }) => box.h * scale >= 0.74));
});

test('a lone object on a huge board keeps a visible dot, and a rotated one turns', () => {
  const scale = 0.002;
  const [dot] = paint([note('perdu', 60_000, 24_000, '#ffb3c1')], scale).filter(({ kind }) => kind === 'fill');
  const [[left, top], [right], [, bottom]] = dot.path;
  assert.ok((right - left) * scale >= 2.4 && (bottom - top) * scale >= 2.4);
  assert.deepEqual([(left + right) / 2, (top + bottom) / 2].map(Math.round), [60_080, 24_080]);
  const turned = paint([{ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 20, fill: '#2f66e8', rotation: 90, rotationActive: true }]);
  assert.deepEqual(turned.map(({ kind }) => kind), ['save', 'rotate', 'fill', 'restore']);
  assert.equal(turned[1].angle, Math.PI / 2);
});

test('text without a chosen colour follows the ink of a dark board', () => {
  const words = [{ id: 'mots', type: 'text', x: 0, y: 0, w: 300, h: 40, text: 'Bonjour' }];
  assert.equal(paint(words, 0.1, 'night').find(({ kind }) => kind === 'bar').color, '#f2f6fc');
  assert.equal(paint(words, 0.1).find(({ kind }) => kind === 'bar').color, '#29263d');
});

test('the cost of the map grows like the number of objects, not faster', () => {
  const scene = count => Array.from({ length: count }, (_, index) => {
    const x = (index % 50) * 200;
    const y = Math.floor(index / 50) * 200;
    if (index % 10 === 9) return { id: `l${index}`, type: 'connector', x, y, w: 0, h: 0, fromId: `n${index - 1}`, toId: `n${index - 2}`, stroke: '#33404b' };
    return note(`n${index}`, x, y, '#fff1a8');
  });
  /** Lectures faites sur les objets : contrairement à un chronomètre, leur nombre ne dépend pas de la machine. */
  function reads(objects) {
    let count = 0;
    const watched = objects.map(object => new Proxy(object, { get: (target, key) => { count++; return target[key]; } }));
    miniatureArea(watched);
    drawMiniature(recorder().context, watched, 0.02);
    return count;
  }
  const [small, large] = [reads(scene(1000)), reads(scene(8000))];
  assert.ok(small > 1000);
  // Huit fois plus d’objets : 8 en proportion, 64 si chacun parcourait tous les autres.
  assert.ok(large < 10 * small, `${small} lectures, puis ${large}`);
});

test('des crochets se devinent à leurs seuls traits', () => {
  const strokes = paint([{ id: 'a', type: 'rect', shape: 'rectangle', figure: 'brackets', x: 0, y: 0, w: 200, h: 100, fill: '#ffffff00', stroke: '#112233' }], 1)
    .filter(({ kind }) => kind === 'stroke');
  assert.equal(strokes.length, 2);
  for (const { path } of strokes) assert.ok(Math.max(...path.map(([x]) => x)) - Math.min(...path.map(([x]) => x)) < 60);
});
