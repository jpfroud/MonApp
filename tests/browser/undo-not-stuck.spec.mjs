// Une étape que rien ne permet de reprendre se dit, puis laisse passer celles d’avant.
import { randomUUID } from 'node:crypto';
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

test('un texte qui agrandit un tableau dans une zone verrouillée s’annule', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -250, 560, 400, { text: 'Zone', locked: true });
  const table = item('table', -460, -200, 440, 300, { text: `canevif/table\n${JSON.stringify(Array(3).fill(['', '', '']))}`, frameParentId: zone.id });
  const held = item('sticky', -440, 20, 60, 60, { text: 'Posé', frameParentId: zone.id });
  const witness = item('sticky', 200, -80, 100, 100, { text: 'Témoin' });
  const f = await pair({ page, browser, baseURL }, [zone, table, held, witness]);
  const text = async () => (await f.read()).find(({ id }) => id === table.id).text;
  try {
    await drag(page, f.at(250, -30), f.at(250, 150));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([200, -80]);
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(...f.at(-240, -50));
    await page.keyboard.insertText('Un long texte de cellule. '.repeat(16));
    await page.keyboard.press('Escape');
    await expect.poll(text).toContain('Un long texte');
    await page.waitForTimeout(800);
    await page.mouse.click(...f.at(400, 300));
    for (let turn = 0; turn < 4 && (await placeOf(f, witness.id)())[1] !== -80; turn++) { await f.undo(); await page.waitForTimeout(500); }
    expect(await placeOf(f, witness.id)()).toEqual([200, -80]);
    expect(await text()).not.toContain('Un long texte');
    expect(await placeOf(f, held.id)()).toEqual([-440, 20]);
  } finally { await f.close(); }
});

test('la zone créée avant l’objet que quelqu’un verrouille attend avec lui, puis tout s’annule', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, [item('sticky', 200, 100, 100, 100, { text: 'A' })]);
  const find = async type => (await f.read()).find(object => object.type === type);
  try {
    await page.keyboard.press('f');
    await drag(page, f.at(-400, -250), f.at(0, 100));
    await expect.poll(() => find('frame')).toBeTruthy();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await drag(page, f.at(250, 150), f.at(-200, -50));
    await expect.poll(async () => Boolean((await find('sticky')).frameParentId)).toBe(true);
    await f.write({ kind: 'update', objectId: (await find('sticky')).id, patch: { locked: true } });
    for (let turn = 0; turn < 3; turn++) { await f.undo(); await page.waitForTimeout(400); }
    expect(await find('frame')).toBeTruthy();
    await f.write({ kind: 'update', objectId: (await find('sticky')).id, patch: { locked: false } });
    await f.undo();
    await expect.poll(async () => (await find('sticky')).x).toBe(200);
    for (let turn = 0; turn < 3 && await find('frame'); turn++) { await f.undo(); await page.waitForTimeout(400); }
    expect(await find('frame')).toBeFalsy();
  } finally { await f.close(); }
});

test('deux objets sortis ensemble, l’un d’une zone verrouillée : une annulation les rend, un rétablissement les ressort', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -200, 300, 400, { text: 'Zone', locked: true });
  const inside = item('sticky', -400, -100, 120, 120, { text: 'Dedans', frameParentId: zone.id }), beside = item('sticky', -160, -100, 120, 120, { text: 'Dehors' });
  const f = await pair({ page, browser, baseURL }, [zone, inside, beside]);
  const places = async () => [await placeOf(f, inside.id)(), await placeOf(f, beside.id)()];
  try {
    await page.mouse.click(...f.at(-340, -40));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(-100, -40)); await page.keyboard.up('Shift');
    await drag(page, f.at(-100, -40), f.at(300, 60));
    await expect.poll(async () => (await places())[0][0]).toBeGreaterThan(-100);
    const out = await places();
    await f.undo();
    await expect.poll(places).toEqual([[-400, -100], [-160, -100]]);
    await expect(page.getByText(/zone est verrouillée/u)).toBeVisible();
    await f.redo();
    await expect.poll(places).toEqual(out);
    await f.undo();
    await expect.poll(places).toEqual([[-400, -100], [-160, -100]]);
  } finally { await f.close(); }
});

test('un texte que quelqu’un verrouille laisse annuler le geste d’avant', async ({ page, browser, baseURL }) => {
  const witness = item('sticky', -500, -80, 120, 120, { text: 'Témoin' }), written = item('sticky', 100, -80, 160, 160, { text: 'Avant' });
  const f = await pair({ page, browser, baseURL }, [witness, written]);
  const text = async () => (await f.read()).find(({ id }) => id === written.id).text;
  try {
    await drag(page, f.at(-440, -20), f.at(-440, 200));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([-500, -80]);
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(...f.at(180, 0));
    await page.keyboard.press('Control+a'); await page.keyboard.press('Control+b');
    await page.keyboard.insertText('Après');
    await page.mouse.click(...f.at(400, 300));
    await expect.poll(text).toBe('Après');
    await f.write({ kind: 'update', objectId: written.id, patch: { locked: true } });
    await f.undo();
    await expect(page.getByText(/verrouillé/u).first()).toBeVisible();
    expect(await placeOf(f, witness.id)()).not.toEqual([-500, -80]);
    await f.undo();
    await expect.poll(placeOf(f, witness.id)).toEqual([-500, -80]);
    expect(await text()).toBe('Après');
  } finally { await f.close(); }
});

test('deux objets déplacés ensemble, dont un que quelqu’un supprime : l’autre reprend sa place, puis le geste d’avant s’annule', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -560, -250, 460, 460, { text: 'Zone' });
  const witness = item('sticky', 400, 200, 100, 100, { text: 'Témoin' });
  const [a, b] = [item('sticky', -540, -150, 120, 120, { text: 'a', frameParentId: zone.id }), item('sticky', -360, -150, 120, 120, { text: 'b', frameParentId: zone.id })];
  const f = await pair({ page, browser, baseURL }, [zone, witness, a, b]);
  try {
    await drag(page, f.at(450, 250), f.at(450, 100));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([400, 200]);
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(-480, -90));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(-300, -90)); await page.keyboard.up('Shift');
    await drag(page, f.at(-300, -90), f.at(200, -90));
    await expect.poll(async () => (await placeOf(f, a.id)())[0]).toBeGreaterThan(-200);
    await f.write({ kind: 'delete', objectId: b.id });
    await f.undo();
    await expect.poll(placeOf(f, a.id)).toEqual([-540, -150]);
    await expect.poll(async () => (await f.read()).find(({ id }) => id === a.id).frameParentId).toBe(zone.id);
    await f.undo();
    await expect.poll(placeOf(f, witness.id)).toEqual([400, 200]);
  } finally { await f.close(); }
});

test('une suite automatique arrêtée par un verrou n’entraîne pas un geste sans rapport', async ({ page, browser, baseURL }) => {
  const witness = item('sticky', -560, 150, 100, 100, { text: 'Témoin' });
  const note = item('sticky', -560, -200, 80, 80, { text: 'Note' });
  const table = item('table', -200, -200, 440, 300, { text: `canevif/table\n${JSON.stringify(Array(3).fill(['', '', '']))}`, layer: 5 });
  const f = await pair({ page, browser, baseURL }, [witness, note, table]);
  const read = async () => (await f.read()).find(({ id }) => id === note.id);
  try {
    await drag(page, f.at(-510, 200), f.at(-400, 280));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([-560, 150]);
    const moved = await placeOf(f, witness.id)();
    await page.keyboard.press('Escape');
    await drag(page, f.at(-520, -160), f.at(20, -50));
    await expect.poll(async () => (await read()).layer ?? 0).toBeGreaterThan(5);
    await f.write({ kind: 'update', objectId: note.id, patch: { locked: true } });
    await f.undo();
    await page.waitForTimeout(800);
    expect(await placeOf(f, witness.id)()).toEqual(moved);
    await f.undo();
    await expect.poll(placeOf(f, witness.id)).toEqual([-560, 150]);
  } finally { await f.close(); }
});

test('un objet verrouillé puis libéré dans une zone verrouillée reprend sa place d’avant', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -250, 700, 450, { text: 'Zone', locked: true });
  const inside = item('sticky', -400, -100, 120, 120, { text: 'Dedans', frameParentId: zone.id });
  const witness = item('sticky', 400, 200, 100, 100, { text: 'Témoin' });
  const f = await pair({ page, browser, baseURL }, [zone, inside, witness]);
  try {
    await drag(page, f.at(450, 250), f.at(450, 100));
    await expect.poll(placeOf(f, witness.id)).not.toEqual([400, 200]);
    const moved = await placeOf(f, witness.id)();
    await page.keyboard.press('Escape');
    await drag(page, f.at(-340, -40), f.at(-100, 60));
    await expect.poll(placeOf(f, inside.id)).not.toEqual([-400, -100]);
    await f.write({ kind: 'update', objectId: inside.id, patch: { locked: true } });
    await f.undo();
    await expect(page.getByText(/verrouillé/u).first()).toBeVisible();
    await f.write({ kind: 'update', objectId: inside.id, patch: { locked: false } });
    await f.undo();
    await expect.poll(placeOf(f, inside.id)).toEqual([-400, -100]);
    expect(await placeOf(f, witness.id)()).toEqual(moved);
  } finally { await f.close(); }
});

test('agrandis ensemble, un seul objet sort d’une zone verrouillée depuis : tout reprend sa forme', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -250, 400, 420, { text: 'Zone' });
  const [a, b] = [item('rect', -480, -180, 120, 120, { frameParentId: zone.id }), item('sticky', -260, -180, 120, 120, { text: 'b', frameParentId: zone.id })];
  const f = await pair({ page, browser, baseURL }, [zone, a, b]);
  const shapes = async () => (await f.read()).filter(({ type }) => type !== 'frame').map(({ x, y, w, h, rotation = 0 }) => [x, y, w, h, rotation].map(Math.round)).sort();
  try {
    const before = await shapes();
    await page.mouse.click(...f.at(-420, -120));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(-200, -120)); await page.keyboard.up('Shift');
    await drag(page, f.at(-140, -60), f.at(240, 100));
    await expect.poll(shapes).not.toEqual(before);
    expect((await f.read()).filter(({ frameParentId }) => frameParentId)).toHaveLength(1);
    await f.write({ kind: 'update', objectId: zone.id, patch: { locked: true } });
    for (let step = 0; step < 3 && JSON.stringify(await shapes()) !== JSON.stringify(before); step++) { await f.undo().catch(() => {}); await page.waitForTimeout(500); }
    expect(await shapes()).toEqual(before);
  } finally { await f.close(); }
});

test('le changement de forme d’un collage, dans une zone verrouillée depuis, s’annule une fois et ne bouche rien', async ({ page, browser, baseURL }) => {
  const zone = item('frame', -500, -300, 1000, 600, { text: 'Zone' });
  const f = await pair({ page, browser, baseURL }, [zone]);
  const pasted = async () => (await f.read()).filter(({ type }) => type !== 'frame').map(({ type }) => type);
  try {
    const canvas = page.getByTestId('board-canvas');
    await page.mouse.move(...f.at(0));
    await canvas.focus();
    await canvas.evaluate(element => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'Un\nDeux\nTrois');
      const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
      if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      element.dispatchEvent(event);
    });
    await page.getByRole('button', { name: 'Coller en post-it', exact: true }).click();
    await expect.poll(pasted).toEqual(['sticky', 'sticky', 'sticky']);
    expect((await f.read()).filter(({ frameParentId }) => frameParentId === zone.id)).toHaveLength(3);
    await page.getByRole('button', { name: 'Changer le collage', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Plusieurs paragraphes', exact: true }).click();
    await expect.poll(pasted).toEqual(['text', 'text', 'text']);
    await f.write({ kind: 'update', objectId: zone.id, patch: { locked: true } });
    await f.undo();
    await expect.poll(pasted).toEqual(['sticky', 'sticky', 'sticky']);
    await expect(page.getByText(/zone est verrouillée/u)).toBeVisible();
    await f.undo();
    await expect.poll(pasted).toEqual([]);
  } finally { await f.close(); }
});

test('un texte importé trop haut, déplacé avec d’autres puis mis en italique : tout s’annule, tout se rétablit', async ({ page, browser, baseURL }) => {
  const groupId = randomUUID();
  // Sa hauteur ne vient pas de son texte : la première mise en forme la corrige, et l’annuler ne la rend pas.
  const text = item('text', -300, -200, 260, 280, { text: 'Trop haut', groupId });
  const note = item('sticky', 60, -200, 120, 120, { text: 'Voisin', groupId });
  const f = await pair({ page, browser, baseURL }, [text, note]);
  const read = async id => (await f.read()).find(object => object.id === id);
  try {
    await drag(page, f.at(120, -140), f.at(120, 20));
    await expect.poll(placeOf(f, text.id)).toEqual([-300, -40]);
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(-280, -25), { modifiers: ['Alt'] });
    await page.getByRole('button', { name: 'Format du texte', exact: true }).click();
    await page.getByRole('button', { name: 'Italique', exact: true }).click();
    await expect.poll(async () => (await read(text.id)).h).toBeLessThan(100);
    await page.keyboard.press('Escape');
    await f.undo();
    await f.undo();
    await expect.poll(placeOf(f, text.id)).toEqual([-300, -200]);
    await expect.poll(placeOf(f, note.id)).toEqual([60, -200]);
    await f.redo();
    await expect.poll(placeOf(f, text.id)).toEqual([-300, -40]);
    await expect.poll(placeOf(f, note.id)).toEqual([60, -40]);
  } finally { await f.close(); }
});
