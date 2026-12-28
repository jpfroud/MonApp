// Une étape que rien ne permet de reprendre se dit, puis laisse passer celles d’avant.
import { expect, test } from '@playwright/test';
import { contextCommand } from './support.mjs';
import { item, pair } from './undo-support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

const drag = async (page, from, to) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
};
const placeOf = (f, id) => async () => { const object = (await f.read()).find(object => object.id === id); return object && [Math.round(object.x), Math.round(object.y)]; };

test('un objet sorti d’une zone verrouillée reprend sa place, et les gestes d’avant s’annulent encore', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -200, 400, 400, { text: 'Zone', locked: true });
  const inside = item('sticky', -400, -100, 120, 120, { text: 'Dedans', frameParentId: zone.id });
  const outside = item('rect', 100, -100, 120, 120);
  const f = await pair({ page, browser, baseURL }, [zone, inside, outside]);
  try {
    await drag(page, f.at(160, -40), f.at(160, 160));
    await expect.poll(placeOf(f, outside.id)).not.toEqual([100, -100]);
    await drag(page, f.at(-340, -40), f.at(400, -40));
    await expect.poll(async () => (await f.read()).find(({ id }) => id === inside.id).frameParentId ?? null).toBe(null);
    await f.undo();
    await expect.poll(placeOf(f, inside.id)).toEqual([-400, -100]);
    await expect(page.getByText(/zone est verrouillée/u)).toBeVisible();
    await f.undo();
    await expect.poll(placeOf(f, outside.id)).toEqual([100, -100]);
  } finally { await f.close(); }
});

test('un objet supprimé d’une zone verrouillée revient hors d’elle, et la page le dit', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -200, 400, 400, { text: 'Zone', locked: true });
  const inside = item('sticky', -400, -100, 120, 120, { text: 'Dedans', frameParentId: zone.id });
  const f = await pair({ page, browser, baseURL }, [zone, inside]);
  try {
    await page.mouse.click(...f.at(-340, -40));
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await f.read()).length).toBe(1);
    await f.undo();
    await expect.poll(placeOf(f, inside.id)).toEqual([-400, -100]);
    await expect(page.getByText(/zone est verrouillée/u)).toBeVisible();
  } finally { await f.close(); }
});

for (const [name, act, changed] of [
  ['groupés', page => page.keyboard.press('Control+g'), object => Boolean(object.groupId)],
  ['tirés ensemble', (page, f) => drag(page, f.at(-40), f.at(-40, 200)), object => object.y > 0],
  ['mis au premier plan', page => page.keyboard.press('Control+]'), object => Boolean(object.layer)],
]) test(`deux objets ${name}, dont un que quelqu’un verrouille : l’étape attend, celles d’avant s’annulent`, async ({ page, browser, baseURL }) => {
  const witness = item('sticky', -500, -80, 120, 120, { text: 'Témoin' });
  const [b, c, d] = [-100, 60, 260].map((x, i) => item('sticky', x, -80, 120, 120, { text: 'bcd'[i] }));
  const f = await pair({ page, browser, baseURL }, [witness, b, c, d]);
  const read = async id => (await f.read()).find(object => object.id === id);
  try {
    await drag(page, f.at(-440, -20), f.at(-440, 200));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([-500, -80]);
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(-40, -20));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(120, -20)); await page.keyboard.up('Shift');
    await act(page, f);
    await expect.poll(async () => changed(await read(b.id)) && changed(await read(c.id))).toBe(true);
    await f.write({ kind: 'update', objectId: b.id, patch: { locked: true } });
    await f.undo();
    await expect(page.getByText(/verrouillé/u).first()).toBeVisible();
    expect(changed(await read(b.id))).toBe(true);
    await f.undo();
    await expect.poll(placeOf(f, witness.id)).toEqual([-500, -80]);
    // Le verrou levé, l’étape passée se reprend.
    await f.write({ kind: 'update', objectId: b.id, patch: { locked: false } });
    await f.undo();
    await expect.poll(async () => changed(await read(b.id)) || changed(await read(c.id))).toBe(false);
  } finally { await f.close(); }
});

test('la colonne d’un planificateur poussée sans changer de rang ne bouche pas les annulations', async ({ page, browser, baseURL }) => {
  const witness = item('sticky', -600, 180, 100, 100, { text: 'Témoin' });
  const f = await pair({ page, browser, baseURL }, [witness]);
  try {
    await page.getByRole('button', { name: 'Tableaux et zones', exact: true }).click();
    const tile = await page.locator('#tables-panel').getByRole('button', { name: 'Planificateur', exact: true }).boundingBox();
    await drag(page, [tile.x + tile.width / 2, tile.y + tile.height / 2], f.at(150, 0));
    const columns = async () => (await f.read()).filter(({ gridArea }) => gridArea).sort((a, b) => a.x - b.x);
    await expect.poll(async () => (await columns()).length).toBe(3);
    await page.keyboard.press('Escape');
    await drag(page, f.at(-550, 230), f.at(-550, 100));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([-600, 180]);
    const [first] = await columns();
    await page.keyboard.press('Escape');
    await drag(page, f.at(first.x + 60, first.y - 20), f.at(first.x + 100, first.y - 20));
    await page.waitForTimeout(800);
    await f.undo();
    await page.waitForTimeout(500);
    if ((await placeOf(f, witness.id)())[1] !== 180) await f.undo();
    await expect.poll(placeOf(f, witness.id)).toEqual([-600, 180]);
  } finally { await f.close(); }
});

test('un verrou d’animation sur une sélection avec un rectangle s’annule', async ({ page, browser, baseURL }) => {
  const objects = [item('rect', -300, -80, 120, 120), item('sticky', -100, -80, 120, 120, { text: 'a' }), item('sticky', 100, -80, 120, 120, { text: 'b' })];
  const f = await pair({ page, browser, baseURL }, objects);
  const locked = async () => (await f.read()).filter(object => object.locked).length;
  try {
    await page.mouse.click(...f.at(-240, -20));
    await page.keyboard.press('Control+a');
    await page.mouse.click(...f.at(-40, -20), { button: 'right' });
    await (await contextCommand(page.getByRole('menu').first(), 'Seuls les animateurs peuvent déverrouiller')).press('Enter');
    const confirm = page.getByRole('dialog').getByRole('button', { name: /Verrouiller|Réserver|Protéger/u });
    await expect.poll(async () => await locked() === 3 || await confirm.count() > 0).toBe(true);
    if (await locked() !== 3) await confirm.last().click();
    await expect.poll(locked).toBe(3);
    await page.keyboard.press('Escape');
    await f.undo();
    await expect.poll(locked).toBe(0);
  } finally { await f.close(); }
});
