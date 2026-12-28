// Annuler rend chaque objet à son plan, et une copie garde l’empilement de l’original.
import { expect, test } from '@playwright/test';
import { item, pair } from './undo-support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

/** Textes du fond vers le devant : rang, puis ordre de création, comme à l’écran. */
const stack = async f => (await f.read()).map((object, index) => ({ object, index }))
  .sort((a, b) => (b.object.type === 'frame') - (a.object.type === 'frame') || (a.object.layer ?? 0) - (b.object.layer ?? 0) || a.index - b.index).map(({ object }) => object.type === 'table' ? 'Tableau' : object.text);
const click = async (page, f, ...points) => {
  for (const [index, point] of points.entries()) {
    if (index) await page.keyboard.down('Shift');
    await page.mouse.click(...f.at(...point));
    if (index) await page.keyboard.up('Shift');
  }
};

for (const key of ['Delete', 'Control+x']) test(`${key} puis annuler : un fond revient derrière ce qu’il portait`, async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, [item('rect', -300, -200, 500, 350, { text: 'Fond', color: '#dddddd' }),
    item('sticky', -250, -100, 120, 120, { text: 'Un' }), item('sticky', 0, -100, 120, 120, { text: 'Deux' })]);
  try {
    await click(page, f, [-280, 130]);
    await page.keyboard.press(key);
    await expect.poll(async () => (await f.read()).length).toBe(2);
    await f.undo();
    await expect.poll(() => stack(f)).toEqual(['Fond', 'Un', 'Deux']);
    await f.redo();
    await expect.poll(async () => (await f.read()).length).toBe(2);
    await f.undo();
    await expect.poll(() => stack(f)).toEqual(['Fond', 'Un', 'Deux']);
  } finally { await f.close(); }
});

test('un objet pris entre deux autres revient entre eux, et trois ensemble gardent leur ordre', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, ['Bas', 'Milieu', 'Haut'].map((text, index) => item('sticky', index * 60 - 100, index * 60 - 150, 160, 160, { text })));
  try {
    await click(page, f, [-20, -20]);
    await page.keyboard.press('Delete');
    await expect.poll(() => stack(f)).toEqual(['Bas', 'Haut']);
    await f.undo();
    await expect.poll(() => stack(f)).toEqual(['Bas', 'Milieu', 'Haut']);
    await page.keyboard.press('Escape');
    await click(page, f, [80, 100], [-90, -140], [-20, -20]);
    await page.keyboard.press('Delete');
    await expect.poll(() => stack(f)).toEqual([]);
    await f.undo();
    await expect.poll(() => stack(f)).toEqual(['Bas', 'Milieu', 'Haut']);
  } finally { await f.close(); }
});

for (const [name, copy] of [['dupliquée', page => page.keyboard.press('Control+d')],
  ['copiée et collée', async page => { await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); }]]) {
  test(`une sélection faite dans le désordre, ${name}, garde son empilement`, async ({ page, browser, baseURL }) => {
    const f = await pair({ page, browser, baseURL }, [item('rect', -500, -300, 400, 300, { text: 'Fond', color: '#dddddd' }),
      item('sticky', -450, -200, 120, 120, { text: 'u' }), item('sticky', -280, -200, 120, 120, { text: 'v' })]);
    try {
      await click(page, f, [-220, -140], [-390, -140], [-480, -20]);
      await copy(page);
      await expect.poll(async () => (await f.read()).length).toBe(6);
      expect((await stack(f)).slice(3)).toEqual(['Fond', 'u', 'v']);
    } finally { await f.close(); }
  });
}

test('deux zones qui se chevauchent, copiées avec leur contenu, gardent leur ordre', async ({ page, browser, baseURL }) => {
  const blue = item('frame', -500, -250, 300, 250, { text: 'Bleue' }), pink = item('frame', -300, -150, 300, 250, { text: 'Rose' });
  const note = item('sticky', -150, -50, 100, 100, { text: 'Note', frameParentId: pink.id });
  const f = await pair({ page, browser, baseURL }, [note, blue, pink].sort((a, b) => (b.type === 'frame') - (a.type === 'frame')));
  try {
    await page.mouse.click(...f.at(300, 200));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await f.read()).length).toBe(6);
    expect((await stack(f)).filter(text => text !== 'Note')).toEqual(['Bleue', 'Rose', 'Bleue', 'Rose']);
  } finally { await f.close(); }
});

test('une forme tournée change de silhouette et garde son angle ; tournée puis groupée, tout s’annule', async ({ page, browser, baseURL }) => {
  const [a, b] = [item('rect', -300, -80, 160, 100, { rotation: 30, rotationActive: true }), item('rect', 100, -80, 160, 100)];
  const f = await pair({ page, browser, baseURL }, [a, b]);
  const read = async () => (await f.read()).find(({ id }) => id === a.id);
  const degrees = ({ rotation = 0, rotationActive, turned }) => rotationActive || turned ? Math.round(rotation) : 0;
  try {
    await page.mouse.click(...f.at(-220, -30));
    await page.getByRole('button', { name: 'Changer de type' }).click();
    await page.getByRole('option', { name: 'Triangle', exact: true }).or(page.getByRole('menuitemradio', { name: 'Triangle', exact: true })).or(page.getByRole('button', { name: 'Triangle', exact: true })).first().click();
    await expect.poll(async () => (await read()).shape).toBe('triangle');
    expect(degrees(await read())).toBe(30);
    await f.undo();
    await expect.poll(async () => (await read()).shape ?? 'rectangle').not.toBe('triangle');
    expect(degrees(await read())).toBe(30);
  } finally { await f.close(); }
});

test('la première rotation d’une forme s’annule encore après l’avoir groupée', async ({ page, browser, baseURL }) => {
  const [a, b] = [item('rect', -300, -80, 160, 100), item('rect', 100, -80, 160, 100)];
  const f = await pair({ page, browser, baseURL }, [a, b]);
  const angle = async () => { const { rotation = 0, rotationActive, turned } = (await f.read()).find(({ id }) => id === a.id); return rotationActive || turned ? Math.round(rotation) : 0; };
  try {
    await page.mouse.click(...f.at(-220, -30));
    await page.mouse.move(...f.at(-128, 32));
    await page.mouse.down();
    await page.mouse.move(...f.at(-180, 90), { steps: 8 });
    await page.mouse.up();
    await expect.poll(angle).not.toBe(0);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+g');
    await expect.poll(async () => (await f.read()).every(({ groupId }) => groupId)).toBe(true);
    await f.undo();
    await expect.poll(async () => (await f.read()).some(({ groupId }) => groupId)).toBe(false);
    await f.undo();
    await expect.poll(angle).toBe(0);
    await f.redo();
    await expect.poll(angle).not.toBe(0);
  } finally { await f.close(); }
});

test('un tableau mis au premier plan garde devant lui ce qui est posé dans ses cases', async ({ page, browser, baseURL }) => {
  const table = item('table', -300, -200, 420, 300, { text: `canevif/table\n${JSON.stringify(Array(3).fill(['', '', '']))}` });
  const f = await pair({ page, browser, baseURL }, [table, item('sticky', -140, -90, 80, 80, { text: 'Dans la case' }), item('sticky', 250, 150, 100, 100, { text: 'Ailleurs' })]);
  try {
    await page.mouse.click(...f.at(-300, -50));
    await page.keyboard.press('Control+]');
    await expect.poll(async () => (await stack(f)).at(-1)).toBe('Dans la case');
    expect(await stack(f)).toEqual(['Ailleurs', 'Tableau', 'Dans la case']);
  } finally { await f.close(); }
});

test('annuler marche aussi depuis le curseur d’opacité, et un clic dans une sélection ne garde que l’objet cliqué', async ({ page, browser, baseURL }) => {
  const [a, b] = [item('rect', -300, -80, 160, 100, { fill: '#2f66e8' }), item('sticky', 100, -80, 160, 160, { text: 'b' })];
  const f = await pair({ page, browser, baseURL }, [a, b]);
  const fill = async () => (await f.read()).find(({ id }) => id === a.id).fill;
  try {
    await page.mouse.click(...f.at(-220, -30));
    await page.getByRole('button', { name: 'Couleur de remplissage' }).click();
    const slider = page.getByRole('slider', { name: 'Opacité' });
    await slider.focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(fill).not.toBe('#2f66e8');
    await f.undo();
    await expect.poll(fill).toBe('#2f66e8');
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(0, 300));
    await page.keyboard.press('Control+a');
    // Glisser emporte encore les deux.
    await page.mouse.move(...f.at(-220, -30)); await page.mouse.down(); await page.mouse.move(...f.at(-220, 30), { steps: 5 }); await page.mouse.up();
    await expect.poll(async () => (await f.read()).every(({ y }) => y > -60)).toBe(true);
    await page.mouse.click(...f.at(-220, 30));
    await page.waitForTimeout(400);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await f.read()).map(({ id }) => id)).toEqual([b.id]);
  } finally { await f.close(); }
});
