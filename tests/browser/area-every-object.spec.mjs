import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { areaBoard, gridOf, item } from './area-board-support.mjs';
import { withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const stroke = { stroke: '#283350', strokeWidth: 4 };
const place = (column, row) => [-1280 + column * 170, -690 + row * 150];
/** Un exemplaire de tout ce que l’on pose sur un tableau, dans 1 340 × 620 à partir de (−1280, −690). */
function everything() {
  const at = (type, text, column, row, fields = {}, w = 130, h = 110) => item(type, text, ...place(column, row), w, h, fields);
  const rect = at('rect', 'Forme', 0, 0), ellipse = at('ellipse', 'Ovale', 1, 0), away = item('sticky', 'Au loin', 900, -690, 130, 130);
  const line = (text, column, row, fields, type = 'connector') => at(type, text, column, row, { ...stroke, points: [{ x: 0, y: 0 }, { x: 100, y: 80 }], ...fields }, 100, 80);
  const pair = randomUUID(), sketch = randomUUID(), nested = at('frame', 'Zone libre', 4, 2, {}, 300, 260);
  const grid = gridOf('Grille', ...place(2, 2), 300, ['Rangé'], { size: 120 });
  const root = at('rect', 'Sujet', 6, 2, { mindMapParentId: null }, 130, 50);
  const ink = { ...stroke, points: [{ x: 0, y: 0 }, { x: 60, y: 60 }] };
  const columns = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const dynamic = { object: at('table', serializeTableText([['Tâche', 'Échéance'], ['Dessiner', '2027-01-04']]), 7, 2, {}, 130, 100), fields: columns, rowLayout: { ids: [randomUUID()], edges: [] } };
  return { gridAreas: [grid.area], tables: [dynamic], objects: [dynamic.object, rect, ellipse, away, at('sticky', 'Post-it', 2, 0), at('text', 'Texte', 3, 0), at('image', 'Image', 4, 0, { url: pixel }),
    // Une icône posée est une image, enregistrée comme les autres.
    at('image', 'Icône', 5, 0, { url: pixel, imageAlt: 'Icône' }), at('card', 'Carte', 6, 0), at('table', 'Tableau\tSimple', 7, 0),
    line('Trait libre', 0, 1, {}, 'line'), line('Flèche libre', 1, 1, {}, 'arrow'), line('Attaché aux deux bouts', 2, 1, { fromId: rect.id, toId: ellipse.id }),
    line('Attaché à un bout', 2, 1, { fromId: ellipse.id }), line('Attaché au loin', 3, 1, { fromId: rect.id, toId: away.id }),
    at('pen', 'Dessin', 4, 1, ink, 60, 60), at('pen', 'Croquis 1', 5, 1, { ...ink, groupId: sketch }, 60, 60), at('pen', 'Croquis 2', 5, 1, { ...ink, groupId: sketch, x: place(5, 1)[0] + 40 }, 60, 60),
    at('sticky', 'Groupe 1', 6, 1, { groupId: pair }, 60), at('sticky', 'Groupe 2', 6, 1, { groupId: pair, x: place(6, 1)[0] + 70 }, 60), at('sticky', 'Tourné', 7, 1, { rotation: 30, rotationActive: true }, 90, 90),
    at('document', encodeBoardDocument({ title: 'Document', blocks: [{ id: 'un', kind: 'paragraph', text: 'Contenu' }] }), 0, 2), at('code', 'const code = 1;', 1, 2),
    at('chart', encodeBoardChart({ ...blankBoardChart(), title: 'Graphique', kind: 'bar', rows: [{ label: 'A', value: 2 }] }), 0, 3), at('sticky', 'Verrouillé', 1, 3, { locked: true }),
    nested, item('sticky', 'Dans la zone libre', nested.x + 40, nested.y + 80, 120, 120, { frameParentId: nested.id }), ...grid.objects,
    root, at('rect', 'Idée', 6, 3, { mindMapParentId: root.id }, 130, 50)] };
}
/** Ce qui ne suit pas : attaché aux deux bouts, un lien va où vont ses objets ; verrouillé et libre, un objet ne se laisse prendre que par une zone qui s’agrandit. */
const stays = ['Au loin', 'Attaché aux deux bouts', 'Attaché au loin', 'Verrouillé'];
/** Une grille posée dans une zone la suit sans lui être rattachée ; ses post-it et le contenu d’une zone libre gardent la leur. */
const homes = zone => ({ Grille: null, Rangé: 'Grille', 'Dans la zone libre': 'Zone libre', ...Object.fromEntries(stays.map(name => [name, null])), other: zone });

test('chaque type du modèle a son exemplaire ici, sauf la vidéo, qui demande une pièce jointe', () => {
  const types = /ObjectType = ([^;]+);/u.exec(readFileSync(new URL('../../src/model.ts', import.meta.url), 'utf8'))[1].match(/\w+/gu);
  expect([...new Set(everything().objects.map(({ type }) => type)), 'video'].sort()).toEqual(types.sort());
});

for (const drawn of [false, true]) {
  test(`une zone ${drawn ? 'dessinée' : 'posée'} par-dessus prend tous les types d’objets et les emporte`, async ({ page }, info) => {
    const zone = item('frame', 'Atelier', -1310, 100, 1420, 720);
    const { objects, gridAreas, tables } = everything();
    const board = await areaBoard(page, { objects: drawn ? objects : [zone, ...objects], gridAreas, tables }, { x: 0, y: 0, zoom: 0.5 });
    const read = async () => {
      const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
      const label = ({ type, text }) => ({ document: 'Document', chart: 'Graphique', table: text?.startsWith('Tâche') ? 'Tableau dynamique' : 'Tableau', code: 'Code' })[type] ?? text;
      const names = new Map(objects.map(object => [object.id, label(object)]));
      return new Map(objects.map(object => [names.get(object.id), { x: Math.round(object.x), y: Math.round(object.y), home: names.get(object.frameParentId) ?? null, frame: object.type === 'frame' && names.get(object.id) === (drawn ? 'Zone' : 'Atelier') }]));
    };
    const drag = async (from, to) => {
      await page.mouse.move(...await board.point(from));
      await page.mouse.down();
      await page.mouse.move(...await board.point({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }), { steps: 5 });
      await page.mouse.move(...await board.point(to), { steps: 5 });
      await page.mouse.up();
    };
    if (drawn) {
      await page.keyboard.press('f');
      await drag({ x: -1310, y: -740 }, { x: 110, y: -20 });
    } else await drag({ x: -1290, y: 780 }, { x: -1290, y: -60 });
    const name = drawn ? 'Zone' : 'Atelier';
    await expect.poll(async () => (await read()).get('Post-it')?.home).toBe(name);
    await info.attach('zone posée', { body: await page.screenshot(), contentType: 'image/png' });
    await page.keyboard.press('Escape');
    const start = await read();
    await drag({ x: -1290, y: -60 }, { x: -790, y: 640 });
    await expect.poll(async () => (await read()).get(name).y).toBe(start.get(name).y + 700);
    const after = await read();
    const table = [...after].filter(([, { frame }]) => !frame).map(([label, { x, y, home }]) => ({ objet: label, suit: x - start.get(label).x === 500 && y - start.get(label).y === 700, zone: home }));
    await info.attach('résultats', { body: JSON.stringify(table, null, 1), contentType: 'application/json' });
    if (process.env.CANEVIF_AREA_TABLE) console.log(table.map(row => `${row.objet} | ${row.suit} | ${row.zone}`).join('\n'));
    const { other, ...own } = homes(name);
    expect(table).toEqual(table.map(({ objet }) => ({ objet, suit: !stays.includes(objet), zone: objet in own ? own[objet] : other })));
    await board.undo();
    await expect.poll(async () => [...await read()]).toEqual([...start]);
  });
}

test('un planificateur entier entre dans une zone et la suit', async ({ page }) => {
  const zone = item('frame', 'Atelier', -1900, 500, 3000, 1000);
  const planner = newPlanner({ x: -1700, y: -900 }, randomUUID);
  const board = await areaBoard(page, { objects: [zone, planner.zone, ...planner.columns.map(({ gridArea: _grid, ...column }) => column)],
    gridAreas: planner.columns.map(({ id }) => ({ objectId: id, noteIds: [] })) }, { x: 0, y: 0, zoom: 0.25 });
  const places = async () => Object.fromEntries((await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text, x, y }) => [text, [Math.round(x), Math.round(y)]]));
  const drag = async (from, to) => {
    await page.mouse.move(...await board.point(from));
    await page.mouse.down();
    await page.mouse.move(...await board.point(to), { steps: 8 });
    await page.mouse.up();
  };
  const start = await places();
  await drag({ x: 1000, y: 1400 }, { x: 1000, y: -100 });
  await expect.poll(async () => (await places()).Atelier[1]).toBe(-1000);
  await page.keyboard.press('Escape');
  await drag({ x: 1000, y: -100 }, { x: 1400, y: 300 });
  await expect.poll(places).toEqual({ ...Object.fromEntries(Object.entries(start).map(([name, [x, y]]) => [name, [x + 400, y + 400]])), Atelier: [-1500, -600] });
});
