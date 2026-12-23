import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardPreviewObjects } from '../../server/board-preview.mjs';
import { syncedCopyContent } from '../../server/board-synced-copies.mjs';
import { frameBox, frameContentTop, frameTitleBox, newFrameStyle, newFrameTitleRoom, shownFrame } from '../../server/frame-appearance.mjs';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { planNoteCluster } from '../../server/note-cluster-layout.mjs';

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
const { areaLayoutPlan } = await import('../../src/area-layout.ts');
const { buildEditablePowerPointScene } = await import('../../src/board-pptx-editable-scene.ts');
const { renderEditableBoardPresentationPptx } = await import('../../src/board-pptx.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { frameTitleColor } = await import('../../src/canvas-object-style.ts');
const { connectionGeometry } = await import('../../src/connection-line.ts');
const { objectsOutsidePages, shownBox } = await import('../../src/export-coverage.ts');
const { areaAround, areaScene } = await import('../../src/frame-layout.ts');
const { frameTitleLine } = await import('../../src/frame-title-line.ts');
const { freedGridArea } = await import('../../src/grid-area.ts');
const { miniatureArea } = await import('../../src/minimap-drawing.ts');
const { stickyBatchPlacement } = await import('../../src/sticky-batch.ts');
hook.deregister();

const saved = { id: 'saved', type: 'frame', text: 'Atelier', x: 100, y: 200, w: 400, h: 300, fontSize: 24, fontWeight: 'bold' };
const fresh = { ...saved, id: 'fresh', ...newFrameStyle };
const note = (id, x, y, extra) => ({ id, type: 'sticky', text: id, color: '#fff1a5', x, y, w: 100, h: 100, ...extra });
/** Une grille neuve telle que le serveur l’enregistre : elle commence à ses post-it. */
const grid = { ...fresh, id: 'grid', gridArea: { version: 1, noteIds: ['a', 'b'] } };
const ranged = layoutGridArea(grid, [note('a', 0, 0, { frameParentId: 'grid' }), note('b', 0, 0, { frameParentId: 'grid' })]);
const board = [{ ...grid, w: ranged.w, h: ranged.h }, ...ranged.placements.map(({ id, x, y }) => note(id, x, y, { frameParentId: 'grid' }))];

test('a new area holds its title, a saved one keeps it above, and a new grid shows it over its notes', () => {
  assert.deepEqual(frameTitleBox(saved, 24), { x: 108, y: 164, width: 384, height: 32 });
  assert.deepEqual([frameBox(saved), shownFrame(saved), frameContentTop(saved)], [{ x: 100, y: 200, w: 400, h: 300 }, saved, 200]);
  assert.deepEqual(frameTitleBox(fresh, 36), { x: 120, y: 216, width: 360, height: 48 });
  assert.deepEqual([frameBox(fresh), shownFrame(fresh), frameContentTop(fresh)], [{ x: 100, y: 200, w: 400, h: 300 }, fresh, 264]);
  assert.equal(frameContentTop({ ...fresh, frameTitleHidden: true }), 200, 'un titre masqué ne prend pas de place');
  // Le titre d’une grille tient au-dessus de ses post-it, dans la zone que l’on voit.
  assert.deepEqual(frameTitleBox(grid, 36), { x: 120, y: 152, width: 360, height: 48 });
  assert.deepEqual(frameBox(grid), { x: 100, y: 136, w: 400, h: 364 });
  assert.deepEqual(frameBox({ ...grid, frameTitleHidden: true }), { x: 100, y: 200, w: 400, h: 300 });
  assert.deepEqual(frameBox({ ...saved, gridArea: grid.gridArea }), { x: 100, y: 200, w: 400, h: 300 }, 'une grille ancienne ne change pas');
  const shown = shownFrame(grid);
  assert.deepEqual([shown.y, shown.h, 'gridArea' in shown], [136, 364, false]);
  assert.deepEqual(shownFrame(shown), shown, 'la bande ne s’ajoute pas deux fois');
  assert.deepEqual(frameTitleBox(shown, 36), frameTitleBox(grid, 36));
});

test('an oversized title never takes a grid out of the limits of the board', () => {
  for (const [area, box] of [[{ ...grid, fontSize: 1e6 }, { y: 200 - 1_350_016, h: 1e6 }], [{ ...grid, h: 1e6 }, { y: 136, h: 1e6 }], [{ ...grid, y: -1e8 }, { y: -1e8, h: 364 }]]) {
    assert.deepEqual(frameBox(area), { x: 100, w: 400, ...box });
  }
});

test('the title reads on the fill of its area', () => {
  assert.equal(frameTitleColor(fresh), '#676581');
  assert.equal(frameTitleColor({ ...saved, fill: '#17242b' }), '#676581', 'au-dessus, le titre est sur le fond du tableau');
  assert.equal(frameTitleColor({ ...fresh, fill: '#17242b' }), '#ffffff');
  assert.equal(frameTitleColor({ ...fresh, fill: '#ffd166' }), '#29263d');
  assert.equal(frameTitleColor({ ...fresh, fill: '#00000000' }), '#676581', 'sans fond, il est sur celui du tableau');
  assert.equal(frameTitleColor({ ...fresh, fill: '#17242bf2' }), '#ffffff', 'presque opaque, le fond porte encore le titre');
});

test('a title too long for its area ends with an ellipsis, on the board as in an export', async () => {
  const measure = value => [...value].length * 10;
  const line = (text, width) => frameTitleLine(text, width, 20, measure);
  assert.equal(line('Un titre court', 140), 'Un titre court');
  assert.equal(line('Un titre court', 139), 'Un titre cou…');
  assert.equal(line('Un titre court', 100), 'Un titre…', 'pas d’espace avant les points');
  assert.equal(line('Idées\n\n  à trier \n', 200), 'Idées à trier');
  assert.equal(line('👩‍👩‍👧 famille', 60), '👩‍👩‍👧…', 'une lettre composée reste entière');
  assert.deepEqual([line('Titre', 9), line('', 200), line(undefined, 200)], ['', '', '']);
  let measured = 0;
  frameTitleLine('mot '.repeat(50_000), 400, 20, value => { measured += value.length; return measure(value); });
  assert.ok(measured < 2_000, 'un très long texte ne ralentit pas le dessin');
  const svg = await renderBoardSvg([{ ...fresh, text: 'Un titre beaucoup trop long pour la largeur de sa zone' }]).text();
  assert.match(svg, /<tspan[^>]*>Un titre[^<]*…<\/tspan>/u);
});

test('exports, the miniature and the thumbnail show the whole grid, title included', async () => {
  const shown = frameBox(board[0]);
  const index = new Map(board.map(object => [object.id, object]));
  assert.deepEqual(miniatureArea(board), { x: shown.x, y: shown.y, width: shown.w, height: shown.h });
  assert.deepEqual(shownBox(board[0], index), shown);
  assert.deepEqual(objectsOutsidePages([...board, note('laid', 130, 140), note('above', 130, 0)], [board[0]]).map(object => object.id), ['above']);
  const svg = await renderBoardSvg(board).text();
  assert.match(svg, new RegExp(`<rect x="${shown.x}" y="${shown.y}" width="${shown.w}" height="${shown.h}" rx="8"`, 'u'));
  assert.ok(svg.includes('>Atelier</tspan>'));
  const [area] = boardPreviewObjects(board).filter(object => object.type === 'frame');
  assert.deepEqual([area.x, area.y, area.w, area.h], [shown.x, shown.y, shown.w, shown.h]);
  // Une liaison s’arrête au bord que l’on voit.
  const link = { id: 'link', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'far', toId: 'grid', lineAnchors: 'outline' };
  const far = note('far', shown.x + shown.w / 2 - 50, shown.y - 500);
  assert.equal(Math.round(connectionGeometry(link, new Map([...board, far, link].map(object => [object.id, object]))).end.y), shown.y);
});

test('switching an area to a grid and back leaves its top edge in place', () => {
  const inside = [note('a', 130, 280, { frameParentId: 'fresh' }), note('b', 260, 280, { frameParentId: 'fresh' })];
  const objects = area => new Map([area, ...inside].map(object => [object.id, object]));
  const { next } = areaLayoutPlan(objects(fresh), 1, 'fresh');
  assert.deepEqual([next.x, next.y, next.noteIds], [100, 264, ['a', 'b']]);
  const laid = { ...fresh, x: next.x, y: next.y, gridArea: { version: 1, noteIds: next.noteIds } };
  assert.equal(frameBox(laid).y, fresh.y);
  const back = areaLayoutPlan(objects(laid), 2, 'fresh').next;
  assert.deepEqual([back.y, back.h, back.noteIds], [200, 364, null]);
  assert.equal(areaLayoutPlan(objects({ ...saved, id: 'fresh' }), 1, 'fresh').next.y, 200, 'une zone ancienne garde sa place');
  // Une grille que l’on ne sait plus décrire devient une zone libre de la même taille à l’écran.
  assert.deepEqual(frameBox(freedGridArea(laid)), frameBox(laid));
  assert.equal(freedGridArea(laid).gridArea, undefined);
});

test('an area placed around others leaves room for its title and for theirs, by the menu and by the server', () => {
  const aside = note('aside', 600, 260);
  for (const [area, top] of [[saved, 200 - 36], [fresh, 200], [{ ...saved, frameTitleHidden: true }, 200]]) {
    const box = areaAround(areaScene([area, aside]), [area.id, aside.id], 32, undefined, newFrameTitleRoom);
    const { frame: { x, y, w, h } } = planNoteCluster([area, aside], { frameId: 'around', title: 'Tout', parentArea: true });
    assert.deepEqual({ x, y, w, h }, box);
    assert.deepEqual([y, y + h], [top - newFrameTitleRoom, 532]);
  }
});

test('a linked copy of a grid keeps its title above, where it covers no note', () => {
  assert.equal(syncedCopyContent(grid).shape, undefined);
  assert.equal(syncedCopyContent(fresh).shape, 'rectangle');
});

test('notes added together start under the title of their area', () => {
  const place = area => stickyBatchPlacement(['Un', 'Deux'], { x: 300, y: 0 }, '#fff1a5', { ...area, w: 900, h: 900 }).bounds.y;
  assert.deepEqual([place(saved), place(fresh), place({ ...fresh, frameTitleHidden: true })], [212, 276, 212]);
  assert.ok(newFrameTitleRoom >= frameContentTop(fresh) - fresh.y);
});

test('an editable PowerPoint slide holds the title of a new area as a native text', async () => {
  const shape = { id: 'shape', type: 'rect', shape: 'rectangle', x: 150, y: 300, w: 120, h: 80, text: 'Idée', frameParentId: 'fresh' };
  const slides = area => buildEditablePowerPointScene([area, { ...shape, frameParentId: area.id }], undefined, new Set());
  const [slide] = slides(fresh);
  const { paragraphs, ...heading } = slide.heading;
  assert.deepEqual(heading, { kind: 'text', x: 20, y: 16, width: 360, height: 48, text: 'Atelier', textColor: '#676581', fontSize: 36, textAlign: 'left', textInset: 0 });
  assert.equal(slide.shapes.length, 1);
  assert.equal(slides(saved)[0].heading, undefined);
  assert.equal(slides({ ...fresh, frameTitleHidden: true })[0].heading, undefined);
  const { strFromU8, unzipSync } = await import('fflate');
  const file = await renderEditableBoardPresentationPptx([slide]);
  const markup = strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))['ppt/slides/slide1.xml']);
  assert.match(markup, /<a:rPr[^>]* b="1"[^>]*>.*?<a:t>Atelier<\/a:t>.*<a:t>Idée<\/a:t>/u);
  assert.throws(() => buildEditablePowerPointScene([{ ...fresh, h: 10 }], undefined, new Set()), /trop petite pour son titre/u);
});
