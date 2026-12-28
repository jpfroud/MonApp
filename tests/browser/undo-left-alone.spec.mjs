// Une étape à plusieurs objets dont une autre personne en a retiré : ce qui reste s’annule, et rien ne se bouche derrière.
import { expect, test } from '@playwright/test';
import { chooseContextCommand, undoReady } from './support.mjs';
import { item, pair } from './undo-support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

const drag = async (page, from, to) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
};
const note = (x, y, text, fields) => item('sticky', x, y, 120, 120, { text, ...fields });
const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Un témoin déplacé d’abord : son étape doit rester accessible sous celle qui se réduit. */
async function scene(context, objects, body) {
  const { page } = context;
  const witness = note(-600, 180, 'Témoin');
  const f = await pair(context, [witness, ...objects]);
  const read = async id => (await f.read()).find(object => object.id === id);
  const place = async () => { const { x, y } = await read(witness.id); return [x, y]; };
  try {
    await drag(page, f.at(-540, 240), f.at(-440, 280));
    await expect.poll(place).not.toEqual([-600, 180]);
    await page.keyboard.press('Escape');
    await body({ ...f, find: read, remove: id => f.write({ kind: 'delete', objectId: id }), witnessReturns: async () => { await f.undo(); await expect.poll(place).toEqual([-600, 180]); } });
  } finally { await f.close(); }
}

test('la zone créée autour d’un objet que quelqu’un supprime se retire, puis revient', async ({ page, browser, baseURL }) => {
  const inside = note(-100, -100, 'Dedans');
  await scene({ page, browser, baseURL }, [inside], async f => {
    const zones = async () => (await f.read()).filter(({ type }) => type === 'frame').length;
    await page.keyboard.press('f');
    await drag(page, f.at(-250, -250), f.at(150, 150));
    await expect.poll(zones).toBe(1);
    await expect.poll(async () => Boolean((await f.find(inside.id)).frameParentId)).toBe(true);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await f.remove(inside.id);
    await f.undo();
    await expect.poll(zones).toBe(0);
    await f.redo();
    await expect.poll(zones).toBe(1);
    await f.undo();
    await expect.poll(zones).toBe(0);
    await f.witnessReturns();
  });
});

for (const [name, act, shown] of [
  ['couleur', async page => { await button(page, 'Couleur des post-it').or(button(page, 'Couleur du post-it')).first().click(); await button(page, 'Appliquer la couleur Gris').click(); }, ({ fill, color }) => fill ?? color],
  ['graisse', async page => { await button(page, 'Format du texte').click(); await button(page, 'Gras').click(); }, ({ fontWeight = 'normal' }) => fontWeight],
]) test(`deux post-it changent de ${name}, quelqu’un en supprime un : l’autre reprend la sienne`, async ({ page, browser, baseURL }) => {
  const [a, b] = [note(-200, -100, 'a'), note(0, -100, 'b')];
  await scene({ page, browser, baseURL }, [a, b], async f => {
    const look = async () => shown(await f.find(a.id));
    const before = await look();
    await page.mouse.click(...f.at(-140, -40));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(60, -40)); await page.keyboard.up('Shift');
    await act(page);
    await expect.poll(look).not.toBe(before);
    await expect.poll(async () => shown(await f.find(b.id))).not.toBe(before);
    const after = await look();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await f.remove(b.id);
    await f.undo();
    await expect.poll(look).toBe(before);
    await f.redo();
    await expect.poll(look).toBe(after);
    await f.undo();
    await expect.poll(look).toBe(before);
    await f.witnessReturns();
  });
});

test('passé d’une zone à une autre, la première verrouillée depuis : il reprend sa place, et le geste se refait', async ({ page, browser, baseURL }) => {
  const from = item('frame', -350, -300, 300, 300, { text: 'Départ' }), to = item('frame', 100, -300, 300, 300, { text: 'Arrivée' });
  const moved = note(-300, -200, 'Voyage', { frameParentId: from.id });
  await scene({ page, browser, baseURL }, [from, to, moved], async f => {
    const place = async () => { const { x, y, frameParentId = null } = await f.find(moved.id); return [Math.round(x), Math.round(y), frameParentId]; };
    await drag(page, f.at(-240, -140), f.at(240, -140));
    await expect.poll(async () => (await place())[2]).toBe(to.id);
    const arrived = await place();
    await page.keyboard.press('Escape');
    await f.write({ kind: 'update', objectId: from.id, patch: { locked: true } });
    await f.undo();
    await expect.poll(place).toEqual([-300, -200, null]);
    await f.redo();
    await expect.poll(place).toEqual(arrived);
    await f.undo();
    await expect.poll(place).toEqual([-300, -200, null]);
    await f.witnessReturns();
  });
});

for (const [name, change] of [['déplacé', id => ({ kind: 'update', objectId: id, patch: { x: -600, y: -300 } })], ['supprimé', id => ({ kind: 'delete', objectId: id })]]) {
  test(`un geste qui ne se rétablit plus, son objet ${name} par quelqu’un, n’emporte pas sa suite automatique ni un geste sans rapport`, async ({ page, browser, baseURL }) => {
    const table = item('table', -300, -250, 440, 300, { text: `canevif/table\n${JSON.stringify(Array(3).fill(['', '', '']))}` });
    const big = item('sticky', 300, -200, 200, 200, { text: 'Grand' });
    await scene({ page, browser, baseURL }, [table, big], async f => {
      const height = async () => Math.round((await f.find(table.id)).h) + JSON.stringify((await f.find(table.id)).points ?? []);
      const before = await height();
      await drag(page, f.at(400, -100), f.at(-220, -200));
      await page.waitForTimeout(1200);
      expect(await height()).not.toBe(before);
      await page.keyboard.press('Escape');
      await f.undo();
      await expect.poll(height).toBe(before);
      await expect.poll(async () => Math.round((await f.find(big.id)).x)).toBe(300);
      await page.waitForTimeout(500);
      await f.write(change(big.id));
      await page.keyboard.press('Control+Shift+z');
      await page.waitForTimeout(1200);
      expect(await height()).toBe(before);
      await undoReady(page);
      await f.witnessReturns();
    });
  });
}

test('deux post-it agrandis ensemble, un supprimé par quelqu’un : l’autre reprend sa taille', async ({ page, browser, baseURL }) => {
  const [a, b] = [note(-200, -200, 'a'), note(0, -200, 'b')];
  await scene({ page, browser, baseURL }, [a, b], async f => {
    const size = async () => { const { x, y, w, h } = await f.find(a.id); return [x, y, w, h].map(Math.round); };
    await page.mouse.click(...f.at(-140, -140));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(60, -140)); await page.keyboard.up('Shift');
    await drag(page, f.at(120, -80), f.at(280, 0));
    await expect.poll(size).not.toEqual([-200, -200, 120, 120]);
    const grown = await size();
    await page.keyboard.press('Escape');
    await f.remove(b.id);
    await f.undo();
    await expect.poll(size).toEqual([-200, -200, 120, 120]);
    await f.redo();
    await expect.poll(size).toEqual(grown);
    await f.undo();
    await expect.poll(size).toEqual([-200, -200, 120, 120]);
    await f.witnessReturns();
  });
});

for (const [name, gone] of [['une image changée', 3], ['l’image de référence', 0], ['l’image qui porte la garde', 1]]) {
  test(`quatre images mises à la même largeur, ${name} supprimée : les autres reprennent leur taille`, async ({ page, browser, baseURL }) => {
    const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const images = [160, 100, 80, 60].map((side, index) => item('image', -400 + index * 180, -200, side, side, { url }));
    await scene({ page, browser, baseURL }, images, async f => {
      const left = images.filter((_, index) => index && index !== gone);
      const widths = async () => { const objects = await f.read(); return left.map(({ id }) => Math.round(objects.find(object => object.id === id).w)); };
      const before = await widths(), wide = left.map(() => 160);
      await page.mouse.click(...f.at(-320, -120));
      await page.keyboard.down('Shift');
      for (const { x, w } of images.slice(1)) await page.mouse.click(...f.at(x + w / 2, -200 + w / 2));
      await page.keyboard.up('Shift');
      await button(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'Redimensionner').click();
      await page.getByRole('menu', { name: 'Redimensionner', exact: true }).getByRole('menuitem', { name: /^Même largeur/u }).click();
      await expect.poll(widths).toEqual(wide);
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await f.remove(images[gone].id);
      await f.undo();
      await expect.poll(widths).toEqual(before);
      await f.redo();
      await expect.poll(widths).toEqual(wide);
      await f.undo();
      await expect.poll(widths).toEqual(before);
      await f.witnessReturns();
    });
  });
}

test('style collé sur deux post-it, un supprimé par quelqu’un : l’autre reprend son apparence, bordure comprise', async ({ page, browser, baseURL }) => {
  const source = note(-500, -200, 'Modèle', { fill: '#b565ce', stroke: '#613883', strokeWidth: 4 });
  const [a, b] = [note(-200, -100, 'a'), note(0, -100, 'b')];
  await scene({ page, browser, baseURL }, [source, a, b], async f => {
    const look = async () => { const { stroke, strokeWidth } = await f.find(a.id); return [stroke, strokeWidth]; };
    await page.mouse.click(...f.at(-440, -140), { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Copier le style');
    await page.mouse.click(...f.at(-140, -40));
    await page.keyboard.down('Shift'); await page.mouse.click(...f.at(60, -40)); await page.keyboard.up('Shift');
    await page.getByTestId('board-canvas').press('ControlOrMeta+Alt+v');
    await expect.poll(look).toEqual(['#613883', 4]);
    await expect.poll(async () => (await f.find(b.id)).strokeWidth).toBe(4);
    await page.keyboard.press('Escape');
    await f.remove(b.id);
    await f.undo();
    await expect.poll(look, 'le filet d’un post-it ordinaire').toEqual(['#25244614', 1]);
    await f.redo();
    await expect.poll(look).toEqual(['#613883', 4]);
    await f.undo();
    await f.witnessReturns();
  });
});

test('déplacés sous un verrou d’animation, un supprimé par une autre personne qui anime : l’autre reprend sa place, encore réservé', async ({ page, browser, baseURL }) => {
  const [a, b] = [note(-200, -100, 'a'), note(0, -100, 'b')];
  await scene({ page, browser, baseURL }, [a, b], async f => {
    const menu = where => where.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    const both = async () => {
      await page.mouse.click(...f.at(-140, -40));
      await page.keyboard.down('Shift'); await page.mouse.click(...f.at(60, -40)); await page.keyboard.up('Shift');
    };
    const state = async () => { const now = await f.find(a.id); return [now.x, now.y, now.locked]; };
    await both();
    await button(page, 'Options de verrouillage').click();
    await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
    await expect.poll(state).toEqual([-200, -100, true]);
    await page.keyboard.press('Escape');
    await both();
    await page.mouse.click(...f.at(-140, -40), { button: 'right' });
    await chooseContextCommand(menu(page), 'Déplacer sans déverrouiller', 'Verrou');
    await drag(page, f.at(-140, -40), f.at(-140, 60));
    await expect.poll(state).toEqual([-200, 0, true]);
    await expect.poll(async () => (await f.find(b.id)).y).toBe(0);
    await page.keyboard.press('Escape');

    const other = await f.colleague();
    await other.mouse.click(...f.at(60, 60), { button: 'right' });
    await chooseContextCommand(menu(other), 'Supprimer malgré le verrou');
    await expect.poll(() => f.find(b.id)).toBeUndefined();
    await page.waitForTimeout(300);
    await f.undo();
    await expect.poll(state).toEqual([-200, -100, true]);
    await f.redo();
    await expect.poll(state).toEqual([-200, 0, true]);
  });
});

for (const count of [3, 2]) for (const [name, act, during] of [
  ['supprimée', async page => { await button(page, 'Supprimer').click(); await button(page.getByRole('alertdialog', { name: 'Supprimer l’étiquette Urgent', exact: true }), 'Supprimer').click(); }, []],
  ['renommée', async page => { await button(page, 'Modifier').click(); await page.getByRole('textbox', { name: 'Nom de l’étiquette', exact: true }).fill('Suivi'); await button(page, 'Enregistrer').click(); }, [{ label: 'Suivi', color: '#d9413b' }]],
]) test(`étiquette ${name} sur ${count} post-it, le premier supprimé par quelqu’un : annuler lui rend son nom et sa couleur`, async ({ page, browser, baseURL }) => {
  const notes = Array.from({ length: count }, (_, rank) => note(-300 + rank * 160, -100, `n${rank}`, { tags: ['Urgent'] }));
  await scene({ page, browser, baseURL }, notes, async f => {
    const tags = async () => (await (await page.request.get(`/api/boards/${new URL(page.url()).searchParams.get('board')}`)).json()).boardTags.tags;
    const tagged = async () => (await f.read()).filter(({ tags }) => tags?.length).map(({ text, tags }) => [text, ...tags]).sort();
    await page.mouse.click(...f.at(-240, -40));
    await button(page, 'Étiquettes du post-it').click();
    const actions = async () => { await button(page, 'Modifier ou supprimer l’étiquette Urgent').click(); };
    await actions();
    await button(page, 'Modifier').click();
    await page.getByRole('button', { name: /^Couleur de l’étiquette/u }).click();
    await button(page.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Rouge').click();
    await button(page, 'Enregistrer').click();
    await expect.poll(tags).toEqual([{ label: 'Urgent', color: '#d9413b' }]);
    await actions();
    await act(page);
    await expect.poll(tags).toEqual(during);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await f.remove(notes[0].id);
    await f.undo();
    await expect.poll(tagged).toEqual(notes.slice(1).map(({ text }) => [text, 'Urgent']));
    await expect.poll(tags).toEqual([{ label: 'Urgent', color: '#d9413b' }]);
    await f.redo();
    await expect.poll(tags).toEqual(during);
    await f.undo();
    await expect.poll(tags).toEqual([{ label: 'Urgent', color: '#d9413b' }]);
  });
});
