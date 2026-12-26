import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSnowfall, flakeSizes, flakeZoom, snowMargin } from '../../src/snow/snowfall.ts';

/** Hasard rejouable : un échec se reproduit. */
function repeatable(seed) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let mixed = Math.imul(seed ^ seed >>> 15, 1 | seed);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
}

const width = 1920, height = 910;
function snowing(seed = 7) {
  const snow = createSnowfall(repeatable(seed));
  snow.follow({ x: 0, y: 0, zoom: 1 });
  snow.resize(width, height);
  return snow;
}
const places = snow => snow.flakes().map(flake => ({ flake, x: flake.x - snowMargin, y: flake.y - snowMargin }));
/** Flocons visibles dans chacune des huit parts de l’écran. */
function spread(snow) {
  const parts = Array(8).fill(0);
  for (const { x, y } of places(snow)) if (x >= 0 && x < width && y >= 0 && y < height) parts[Math.floor(x / width * 4) + 4 * Math.floor(y / height * 2)]++;
  return parts;
}
function wellSpread(snow, moment) {
  const parts = spread(snow);
  const seen = parts.reduce((sum, count) => sum + count, 0);
  assert.ok(seen >= 160 && seen <= 245, `${moment} : ${seen} flocons visibles`);
  assert.ok(Math.min(...parts) >= 9 && Math.max(...parts) <= 48, `${moment} : ${parts}`);
}

test('environ deux cents flocons, partout, beaucoup de petits et peu de grands', () => {
  const snow = snowing();
  wellSpread(snow, 'au départ');
  const sizes = snow.flakes().map(({ size }) => flakeSizes.smallest + size * (flakeSizes.largest - flakeSizes.smallest));
  assert.ok(sizes.filter(size => size < 12).length > sizes.length * .4);
  const large = sizes.filter(size => size > 22).length;
  assert.ok(large > 5 && large < sizes.length * .3, `${large} grands`);
  assert.ok(new Set(snow.flakes().map(({ shape }) => shape)).size >= 5);
  const falls = snow.flakes().map(({ fall }) => fall).sort((a, b) => a - b);
  assert.ok(falls[falls.length >> 1] > 25 && falls[falls.length >> 1] < 38, `chute médiane ${falls[falls.length >> 1]}`);
});

test('la neige se déplace exactement comme le tableau, et revient par le bord opposé', () => {
  const snow = snowing();
  const before = places(snow);
  assert.equal(snow.follow({ x: 0, y: 0, zoom: 1 }), false);
  assert.equal(snow.follow({ x: 28, y: -48, zoom: 1 }), true);
  let wrapped = 0;
  for (const { flake, x, y } of before) {
    const across = flake.x - snowMargin - x - 28, down = flake.y - snowMargin - y + 48;
    if (Math.abs(across) > 1e-6 || Math.abs(down) > 1e-6) {
      wrapped++;
      assert.ok([0, width + 2 * snowMargin].some(side => Math.abs(Math.abs(across) - side) < 1e-6), String(across));
      assert.ok([0, height + 2 * snowMargin].some(side => Math.abs(Math.abs(down) - side) < 1e-6), String(down));
    }
  }
  assert.ok(wrapped < before.length * .12, `${wrapped} flocons ont changé de bord`);
  assert.equal(snow.leaving().length, 0);
});

test('en zoomant, chaque flocon qui reste garde sa place dans le tableau, sans géant', () => {
  for (const zoom of [1.1, .9]) {
    const snow = snowing();
    const before = new Map(places(snow).map(({ flake, x, y }) => [flake, { x, y }]));
    const view = { x: 960 - 960 * zoom, y: 455 - 455 * zoom, zoom };
    snow.follow(view);
    const kept = places(snow).filter(({ flake }) => before.has(flake));
    for (const { flake, x, y } of kept) {
      const { x: left, y: top } = before.get(flake);
      assert.ok(Math.abs(x - (left * zoom + view.x)) < 1e-6 && Math.abs(y - (top * zoom + view.y)) < 1e-6);
    }
    assert.ok(kept.length > before.size * .7, `zoom ${zoom} : ${kept.length} flocons gardés`);
    // Un flocon neuf paraît peu à peu ; celui qui s’en va s’efface de même.
    assert.ok(places(snow).filter(({ flake }) => !before.has(flake)).every(({ flake }) => flake.shown < .5));
    snow.fall(.05);
    assert.ok(snow.leaving().every(({ shown }) => shown > .6 && shown < 1));
    for (let frame = 0; frame < 20; frame++) snow.fall(.05);
    assert.equal(snow.leaving().length, 0);
  }
  assert.ok(flakeZoom(4) * flakeSizes.largest < 40);
  assert.ok(flakeZoom(.0001) * flakeSizes.smallest > 3);
});

test('ni trou ni paquet après un long trajet, un grand saut, des zooms ou une chute d’une heure', () => {
  for (const seed of [1, 2, 3]) {
    const snow = snowing(seed);
    const view = { x: 0, y: 0, zoom: 1 };
    const go = (change, frames, moment) => {
      for (let frame = 0; frame < frames; frame++) {
        change(view);
        snow.follow(view);
        snow.fall(1 / 60);
      }
      wellSpread(snow, `${moment} (${seed})`);
    };
    const zoomAt = (x, y, factor) => camera => {
      camera.x = x - (x - camera.x) * factor;
      camera.y = y - (y - camera.y) * factor;
      camera.zoom *= factor;
    };
    go(camera => { camera.x -= 90; camera.y += 55; }, 600, 'long trajet');
    go(camera => { camera.x += 250_000.5; camera.y -= 80_000; }, 1, 'grand saut');
    go(zoomAt(300, 200, 1.02), 70, 'zoom vers un coin');
    go(zoomAt(1500, 800, .97), 150, 'dézoom vers un autre');
    go(camera => { Object.assign(camera, { x: -4000, y: 900, zoom: 3 }); }, 1, 'zoom d’un coup, ailleurs');
    go(camera => { Object.assign(camera, { x: 700, y: 300, zoom: .06 }); }, 1, 'dézoom d’un coup, ailleurs');
    // Le tremblement d’un pincement n’use pas la neige.
    let turn = 0;
    go(camera => zoomAt(960, 455, turn++ % 2 ? 1.004 : 1 / 1.004)(camera), 1200, 'va-et-vient');
    for (let second = 0; second < 3600; second++) snow.fall(1);
    wellSpread(snow, `une heure (${seed})`);
  }
});

test('pendant un cadrage rapide, la neige visible couvre tout l’écran sans se tasser', () => {
  // Ce que l’œil voit : chaque flocon compte pour son opacité, ceux qui s’effacent aussi.
  const seen = snow => {
    const parts = Array(32).fill(0);
    for (const { x, y, shown } of [...snow.flakes(), ...snow.leaving()]) {
      const column = Math.floor((x - snowMargin) / width * 8), row = Math.floor((y - snowMargin) / height * 4);
      if (column >= 0 && column < 8 && row >= 0 && row < 4) parts[column + 8 * row] += shown;
    }
    return parts;
  };
  for (const [target, frames] of [[.1, 11], [.06, 1], [3, 11], [4, 1]]) {
    const snow = snowing(11);
    for (let frame = 1; frame <= frames + 5; frame++) {
      const zoom = 1 + (target - 1) * (1 - (1 - Math.min(1, frame / frames)) ** 3);
      snow.follow({ x: 960 - 960 * zoom, y: 455 - 455 * zoom, zoom });
      snow.fall(1 / 60);
      const parts = seen(snow), total = parts.reduce((sum, part) => sum + part, 0);
      const moment = `vers ${target}, image ${frame} : ${Math.round(total)} au total, ${Math.round(Math.max(...parts))} au plus`;
      assert.ok(total > 120 && total < 260, moment);
      assert.ok(Math.max(...parts) < 26, moment);
    }
  }
});

test('un écran agrandi ou réduit garde sa densité, sans refaire les flocons déjà là', () => {
  const snow = snowing();
  const before = new Set(snow.flakes());
  snow.resize(width / 2, height);
  assert.ok(snow.flakes().every(flake => before.has(flake)));
  const kept = new Set(snow.flakes());
  snow.resize(width, height);
  assert.equal(snow.flakes().filter(flake => kept.has(flake)).length, kept.size);
  wellSpread(snow, 'écran agrandi');
  // Très grand écran, au plafond : la partie neuve reçoit sa part.
  snow.resize(3840, 2160);
  snow.resize(5120, 2160);
  const right = places(snow).filter(({ x }) => x >= 3840).length;
  assert.ok(right > snow.flakes().length * .18, `${right} flocons à droite`);
  snow.resize(20, 20);
  assert.ok(snow.flakes().length > 0);
});
