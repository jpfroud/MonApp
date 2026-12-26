import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

const near = value => Math.round(value * 10) / 10;
const make = (type, x, y, w, h, extra = {}) => ({ id: newId(), type, x, y, w, h, ...extra });
const place = ({ x, y, w, h }) => [x, y, w, h].map(near);

async function visit(browser, objects, run) {
  const board = await visitorBoard(browser, { objects });
  try {
    const { address } = await board.link();
    const guest = await board.open();
    const writes = board.watchWrites(guest);
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const saved = async () => {
      const byId = new Map((await board.scene()).objects.map(object => [object.id, object]));
      return objects.map(({ id }) => byId.get(id));
    };
    const stage = await canvasStage(guest);
    await stage.canvas.press('Control+a');
    await expect(guest.locator('.object-bar').first()).toBeVisible();
    await run({ board, guest, writes, saved, stage, places: async () => (await saved()).map(place) });
  } finally { await board.close(); }
}
/** Le cadre d’une sélection dépasse de cinq points le contour des objets. */
async function pull({ guest, stage }, from, to, cursor) {
  const start = stage.at(...from);
  await guest.mouse.move(start.x, start.y);
  await expect(stage.canvas).toHaveCSS('cursor', cursor);
  await stage.drag(from, to);
}
async function undo({ guest, stage }) {
  await expect(guest.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await stage.canvas.press('Control+z');
}

test('un visiteur étire plusieurs objets de toutes sortes d’un seul geste, et une annulation rend tout', async ({ browser }) => {
  const shape = make('rect', -300, -200, 100, 100, { text: 'Forme', shape: 'rectangle' });
  const last = make('ellipse', -100, -200, 100, 100, { text: 'Fin' });
  const objects = [shape, last, make('text', -300, -60, 120, 60, { text: 'Titre', fontSize: 20 }),
    make('pen', -100, -60, 60, 40, { points: [{ x: 0, y: 0 }, { x: 60, y: 40 }] }),
    make('connector', -200, -150, 100, 0, { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], fromId: shape.id, toId: last.id }),
    make('sticky', -100, 0, 100, 100, { text: 'Note' })];
  await visit(browser, objects, async scene => {
    const before = await scene.places();
    await pull(scene, [5, 105], [155, 255], 'nwse-resize');
    await expect.poll(async () => (await scene.places())[0]).toEqual([-300, -200, 150, 150]);
    const after = await scene.saved();
    expect(after[1]).toMatchObject({ x: 0, y: -200, w: 150, h: 150 });
    expect(after[2]).toMatchObject({ w: 180, fontSize: 30 });
    expect(after[3].points).toEqual([{ x: 0, y: 0 }, { x: 90, y: 60 }]);
    expect(after[4]).toMatchObject({ fromId: shape.id, toId: last.id });
    expect(scene.writes).toHaveLength(1);
    await undo(scene);
    await expect.poll(scene.places).toEqual(before);
    expect((await scene.saved())[3].points).toEqual([{ x: 0, y: 0 }, { x: 60, y: 40 }]);
  });
});

test('une zone grandit pour un visiteur avec son contenu et sa voisine, par un coin puis par un côté', async ({ browser }) => {
  const area = make('frame', -300, -200, 300, 200, { text: 'Zone' });
  const objects = [area, make('rect', -280, -140, 80, 80, { text: 'Dedans', shape: 'rectangle', frameParentId: area.id }),
    make('rect', 20, -160, 80, 80, { text: 'Voisine', shape: 'rectangle' })];
  await visit(browser, objects, async scene => {
    const before = await scene.places();
    await pull(scene, [105, 5], [305, 105], 'nwse-resize');
    await expect.poll(scene.places).toEqual([[-300, -200, 450, 300], [-270, -110, 120, 120], [180, -140, 120, 120]]);
    expect((await scene.saved())[1].frameParentId).toBe(area.id);
    await undo(scene);
    await expect.poll(scene.places).toEqual(before);
    expect((await scene.saved())[1].frameParentId).toBe(area.id);
    await pull(scene, [105, -100], [305, -100], 'ew-resize');
    await expect.poll(scene.places).toEqual([[-300, -200, 450, 200], [-270, -140, 120, 80], [180, -160, 120, 80]]);
    expect(scene.writes.filter(({ kind }) => kind === 'edit')).toHaveLength(2);
  });
});
