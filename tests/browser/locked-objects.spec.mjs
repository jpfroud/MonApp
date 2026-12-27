import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function board(page, objects, name = 'Verrous') {
  const imported = await page.request.post('/api/boards/import', { data: { name, objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return board.id;
}

/** Couleur d’un point de l’écran, lue dans le canevas. */
const colorAt = (page, x, y) => page.getByTestId('board-canvas').evaluate((canvas, { x, y }) => {
  const box = canvas.getBoundingClientRect();
  return [...canvas.getContext('2d').getImageData((x - box.x) * canvas.width / box.width, (y - box.y) * canvas.height / box.height, 1, 1).data].slice(0, 3);
}, { x, y });

const dark = [27, 39, 51];
/** Le carré du cadenas couvre-t-il ce coin ? Lu à gauche et à droite du dessin blanc. */
const lockAt = async (page, [x, y]) => {
  const seen = await Promise.all([-7, 7].map(side => colorAt(page, x + side, y - 4)));
  return seen.every(color => color.every((value, index) => value === dark[index]));
};

test('au repos, un objet verrouillé ressemble aux autres ; choisi, il porte un cadenas sur son coin', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const from = randomUUID();
  const to = randomUUID();
  const item = (type, x, y, extra = {}) => ({ id: randomUUID(), type, text: 'Objet', x, y, w: 150, h: 120, locked: true, ...extra });
  await centred(page, [
    item('sticky', -420, -200, { id: from }), item('sticky', -420, 0, { locked: false, id: to }),
    item('rect', -220, -200), item('ellipse', -20, -200), item('text', 180, -200, { h: 50 }),
    item('frame', -220, 0, { w: 220, h: 160 }), item('rect', 60, 20, { rotation: 90, rotationActive: true }),
    { id: randomUUID(), type: 'arrow', x: 300, y: 20, w: 120, h: 90, locked: true },
    { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: from, toId: to, locked: true },
  ]);
  const at = await middle(page);
  // Une zone se prend par son titre. Où cliquer, puis le coin du cadenas : en bas à droite, tourné avec l’objet, ou au bout du trait.
  const locked = [
    [at(-400, -100), at(-270, -80)], [at(-145, -140), at(-70, -80)], [at(55, -140), at(130, -80)], [at(255, -175), at(330, -150)],
    [at(-195, -13), at(0, 160)], [at(135, 80), at(75, 155)], [at(360, 65), at(420, 110)],
  ];
  await expect.poll(async () => (await colorAt(page, ...at(-400, -100)))[2]).toBeLessThan(200);
  const none = async () => { for (const [, corner] of locked) expect(await lockAt(page, corner)).toBe(false); };
  await none();
  await page.screenshot({ path: test.info().outputPath('repos.png') });
  for (const [press, corner] of locked) {
    await page.mouse.click(...press);
    await expect.poll(() => lockAt(page, corner)).toBe(true);
    // La barre se réduit au cadenas ; son nom dit l’état.
    const bar = page.getByRole('group', { name: /post-it verrouillé|Commandes de la sélection/u });
    await expect(bar.getByRole('button', { name: /^Déverrouiller/u })).toBeVisible();
    await expect(bar.getByRole('button')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect.poll(() => lockAt(page, corner)).toBe(false);
  }
  await page.mouse.click(...at(-345, 60));
  await none();
});

test('le cadre prend les objets verrouillés et montre leurs cadenas pendant le tracé ; la barre les libère ensemble', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await centred(page, [shape('sticky', 'Un', -300, { locked: true }), shape('sticky', 'Deux', -140, { locked: true }), shape('sticky', 'Trois', 20, { locked: true })]);
  const at = await middle(page);
  const corners = [at(-180, 60), at(-20, 60), at(140, 60)];
  const shown = () => Promise.all(corners.map(corner => lockAt(page, corner)));
  await expect.poll(async () => (await colorAt(page, ...at(-290, 40)))[2]).toBeLessThan(200);
  await page.keyboard.down('Shift');
  await page.mouse.move(...at(-340, -100));
  await page.mouse.down();
  await page.mouse.move(...at(-200, 20), { steps: 5 });
  await expect.poll(shown).toEqual([true, false, false]);
  await page.mouse.move(...at(-60, 20), { steps: 5 });
  await expect.poll(shown).toEqual([true, true, false]);
  await page.mouse.move(...at(100, 20), { steps: 5 });
  await expect.poll(shown).toEqual([true, true, true]);
  await page.screenshot({ path: test.info().outputPath('trace.png') });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(shown).toEqual([true, true, true]);
  const bar = page.getByRole('group', { name: 'Commandes de la sélection', exact: true });
  await expect(bar.getByRole('button')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('trois.png') });
  await bar.getByRole('button', { name: /^Déverrouiller/u }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Un: false, Deux: false, Trois: false });
  await expect(page.getByRole('button', { name: 'Gras', exact: true })).toBeVisible();
  // Le canevas se redessine à l’image qui suit la barre.
  await expect.poll(shown).toEqual([false, false, false]);
  await undo(page);
  await expect.poll(() => locks(page, id)).toEqual({ Un: true, Deux: true, Trois: true });
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(0, 250));
  await expect.poll(shown).toEqual([false, false, false]);
});

test('entourer des objets libres laisse le décor verrouillé ; Ctrl+Maj prend tout', async ({ page }) => {
  await registerByApi(page, 'Camille');
  await centred(page, [shape('rect', 'Décor', -320, { y: -120, w: 420, h: 240, locked: true }), shape('sticky', 'Un', -300), shape('sticky', 'Deux', -140)]);
  const at = await middle(page);
  await expect.poll(async () => (await colorAt(page, ...at(-290, 40)))[2]).toBeLessThan(200);
  const surround = async (decor, ...keys) => {
    for (const key of keys) await page.keyboard.down(key);
    await page.mouse.move(...at(-360, -160));
    await page.mouse.down();
    await page.mouse.move(...at(20, 80), { steps: 6 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect.poll(() => lockAt(page, at(100, 120))).toBe(decor);
    await page.mouse.up();
    for (const key of keys.reverse()) await page.keyboard.up(key);
  };
  await surround(false, 'Shift');
  await expect(page.getByRole('button', { name: 'Aligner la sélection', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtrer par type', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await surround(true, 'Control', 'Shift');
  await expect(page.getByRole('button', { name: 'Filtrer par type', exact: true })).toBeVisible();
});

test('« Dissocier » reste au clic droit après avoir déplacé le groupe', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const groupId = randomUUID();
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -60, w: 120, h: 120, groupId });
  const id = await board(page, [note('Un', -160), note('Deux', 0)]);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  await page.mouse.move(...at(-100, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-60, 40), { steps: 6 });
  await page.mouse.move(...at(-20, 80), { steps: 6 });
  await page.mouse.up();
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  await expect.poll(async () => (await objects()).every(object => object.y > -20)).toBe(true);
  await page.mouse.click(...at(-20, 80), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu').first(), 'Dissocier', 'Organiser');
  await expect.poll(async () => (await objects()).some(object => object.groupId)).toBe(false);
});

const locks = async (page, id) => Object.fromEntries((await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(object => [object.text, Boolean(object.locked)]));
const shape = (type, text, x, extra = {}) => ({ id: randomUUID(), type, text, x, y: -60, w: 120, h: 120, ...extra });
async function middle(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
}
const toast = page => page.locator('.toast');

test('un geste refusé par un verrou le dit une fois et propose de déverrouiller', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await board(page, [shape('rect', 'Décor', -160, { locked: true }), shape('sticky', 'Libre', 40)]);
  const at = await middle(page);
  await page.mouse.move(...at(-100, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-60, 40), { steps: 8 });
  await page.mouse.up();
  await expect(toast(page)).toContainText('Cet objet est verrouillé.');
  await page.screenshot({ path: test.info().outputPath('geste-refuse.png') });

  // Supprimer le dit aussi, et ne supprime rien.
  await page.keyboard.press('Delete');
  await expect(toast(page)).toContainText('il n’a pas été supprimé');
  expect(Object.keys(await locks(page, id)).length).toBe(2);
  await toast(page).getByRole('button', { name: 'Déverrouiller', exact: true }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Décor: false, Libre: false });
  await expect(toast(page)).toContainText('1 objet déverrouillé.');

  // Annuler rend le verrou.
  await page.getByTestId('board-canvas').press('Control+z');
  await expect.poll(() => locks(page, id)).toEqual({ Décor: true, Libre: false });
});

test('« Tout déverrouiller » libère tous les types ; un membre laisse les verrous des animateurs et l’apprend', async ({ page, browser }) => {
  await registerByApi(page, 'Animatrice');
  const id = await board(page, [shape('rect', 'Rectangle', -320, { locked: true }), shape('frame', 'Zone', -160, { locked: true }),
    shape('sticky', 'Note', 0, { locked: true }), shape('sticky', 'Réservé', 160)]);
  const at = await middle(page);
  await page.mouse.click(...at(220, 0));
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Rectangle: true, Zone: true, Note: true, Réservé: true });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Membre');
    await grantByApi(page, id, email, 'editor');
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const there = await middle(member);
    await member.mouse.click(...there(60, 0), { button: 'right' });
    await member.getByRole('menuitem', { name: 'Tout déverrouiller', exact: true }).click();
    await expect.poll(() => locks(page, id)).toEqual({ Rectangle: false, Zone: false, Note: false, Réservé: true });
    await expect(toast(member)).toContainText('3 objets déverrouillés. Un verrou reste.');
  } finally { await context.close(); }

  await page.mouse.click(...at(0, 200), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Tout déverrouiller', exact: true }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Rectangle: false, Zone: false, Note: false, Réservé: false });

  // Le cadenas reprend le dernier niveau : un membre ne peut pas lever ce verrou.
  await page.mouse.click(...at(60, 0));
  await page.getByRole('button', { name: 'Verrouiller le post-it', exact: true }).click();
  await expect.poll(async () => (await locks(page, id)).Note).toBe(true);
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' })).toHaveAttribute('aria-checked', 'true');
});

test('à 390 px, le geste refusé s’explique ; un lecteur ne voit pas de message, et personne ne voit de cadenas au repos', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille');
  const id = await board(page, [shape('rect', 'Décor', -60, { locked: true })]);
  const drag = async view => {
    // Le milieu du canevas tombe dans l’objet, barres comprises.
    const at = await middle(view);
    await view.mouse.move(...at(0, 0));
    await view.mouse.down();
    await view.mouse.move(...at(30, 30), { steps: 6 });
    await view.mouse.up();
  };
  const locksShown = view => view.getByTestId('board-canvas').evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < data.length; index += 4) if (data[index] === 27 && data[index + 1] === 39 && data[index + 2] === 51) return true;
    return false;
  });
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="board-canvas"]');
    const { data } = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
    return data[0] === 255 && data[1] === 255 && data[2] === 255;
  });
  expect(await locksShown(page)).toBe(false);
  await drag(page);
  const unlock = toast(page).getByRole('button', { name: 'Déverrouiller', exact: true });
  await expect(unlock).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('telephone.png') });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lecture');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.waitForFunction(() => {
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const { data } = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
      return data[0] === 255 && data[1] === 255 && data[2] === 255;
    });
    expect(await locksShown(reader)).toBe(false);
    await drag(reader);
    await expect(toast(reader)).toHaveCount(0);
  } finally { await context.close(); }
});

const placed = async (page, id) => Object.fromEntries((await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(object => [object.text || object.type, object]));
/** Ouvre le tableau centré sur l’origine, quel que soit son contenu. */
const centred = async (page, objects) => {
  const id = await board(page, objects);
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return id;
};
const addToSelection = async (page, x, y) => {
  await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  await page.keyboard.up('Shift');
};
const undo = page => page.getByTestId('board-canvas').press('Control+z');

test('verrouiller un tableau verrouille ce que portent ses cellules ; le déverrouiller le rend', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const table = { id: randomUUID(), type: 'table', text: `canevif/table\n${JSON.stringify([['', ''], ['', '']])}`, x: -300, y: -200, w: 400, h: 300 };
  const id = await centred(page, [table, shape('sticky', 'Dedans', -290, { y: -190 }), shape('rect', 'Aussi', -80, { y: -30 }), shape('sticky', 'Dehors', 200)]);
  const locked = async () => Object.fromEntries((await (await page.request.get(`/api/boards/${id}`)).json()).objects
    .map(object => [object.type === 'table' ? 'Tableau' : object.text, Boolean(object.locked)]));
  const [none, all] = [false, true].map(value => ({ Tableau: value, Dedans: value, Aussi: value, Dehors: false }));
  const at = await middle(page);
  await page.mouse.click(...at(70, -170));
  await page.getByTestId('board-canvas').press('Control+Shift+l');
  await expect.poll(locked).toEqual(all);
  await expect(toast(page)).toContainText('3 objets verrouillés.');
  await page.screenshot({ path: test.info().outputPath('tableau-verrouille.png') });
  await undo(page);
  await expect.poll(locked).toEqual(none);
  await page.getByTestId('board-canvas').press('Control+y');
  await expect.poll(locked).toEqual(all);
  // Le geste refusé propose de lever le verrou du tableau, contenu compris.
  await page.keyboard.press('Escape');
  await page.mouse.move(...at(70, -170));
  await page.mouse.down();
  await page.mouse.move(...at(110, -130), { steps: 6 });
  await page.mouse.up();
  await toast(page).getByRole('button', { name: 'Déverrouiller', exact: true }).click();
  await expect.poll(locked).toEqual(none);

  // Un post-it réservé aux animateurs garde son verrou quand le tableau se libère, et la page le dit.
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(-230, -130));
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
  await expect.poll(locked).toEqual({ ...none, Dedans: true });
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(70, -170));
  await page.getByTestId('board-canvas').press('Control+Shift+l');
  await expect.poll(locked).toEqual(all);
  await expect(toast(page)).toContainText('2 objets verrouillés.');
  await page.getByTestId('board-canvas').press('Control+Shift+l');
  await expect.poll(locked).toEqual({ ...none, Dedans: true });
  await expect(toast(page)).toContainText('2 objets déverrouillés. Un verrou reste. S’il est réservé aux animateurs, eux seuls peuvent le lever.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath('tableau-390.png') });
});

test('une sélection mêlée : déplacer, mettre en forme et supprimer agissent sur le reste et le disent', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await centred(page, [shape('sticky', 'Libre', -200), shape('rect', 'Fixe', 40, { locked: true })]);
  const at = await middle(page);
  const both = async () => {
    await page.keyboard.press('Escape');
    await page.mouse.click(...at(-140, 0));
    await addToSelection(page, ...at(100, 0));
  };
  await both();
  await page.mouse.move(...at(-140, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-100, 100), { steps: 6 });
  await page.mouse.up();
  await expect(toast(page)).toContainText('Un objet verrouillé est resté en place.');
  await expect.poll(async () => { const now = await placed(page, id); return [now.Libre.x, now.Fixe.x]; }).toEqual([-160, 40]);
  await page.getByRole('button', { name: 'Gras', exact: true }).click();
  await expect(toast(page)).toContainText('Un objet verrouillé est resté sans changement.');
  await expect.poll(async () => { const now = await placed(page, id); return [now.Libre.fontWeight, now.Fixe.fontWeight]; }).toEqual(['bold', undefined]);
  await page.screenshot({ path: test.info().outputPath('selection-melee.png') });
  await page.getByTestId('board-canvas').press('Delete');
  await expect(toast(page)).toContainText('Un objet verrouillé est resté.');
  await expect.poll(() => locks(page, id)).toEqual({ Fixe: true });
});

test('au clic droit, une sélection verrouillée se range dans une zone ou se supprime ; un verrou d’animation tient', async ({ page, browser }) => {
  await registerByApi(page, 'Animatrice');
  const id = await centred(page, [shape('sticky', 'Une', -200, { locked: true }), shape('rect', 'Deux', -40, { locked: true }), shape('sticky', 'Réservé', 200)]);
  const at = await middle(page);
  await page.mouse.click(...at(260, 0));
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
  await expect.poll(async () => (await locks(page, id)).Réservé).toBe(true);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    await grantByApi(page, id, await registerByApi(member, 'Membre'), 'editor');
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const there = await middle(member);
    const menu = member.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await member.mouse.click(...there(-140, 0));
    await addToSelection(member, ...there(20, 0));
    await member.mouse.click(...there(20, 0), { button: 'right' });
    await chooseContextCommand(menu, 'Zone');
    await expect.poll(async () => { const { Une, Deux } = await placed(page, id); return [Boolean(Une.frameParentId), Une.frameParentId === Deux.frameParentId, Une.locked, Deux.locked]; })
      .toEqual([true, true, true, true]);
    await member.keyboard.press('Escape');
    await undo(member);
    await expect.poll(async () => (await placed(page, id)).Une.frameParentId ?? null).toBe(null);

    await member.keyboard.press('Escape');
    await member.mouse.click(...there(20, 0), { button: 'right' });
    await member.screenshot({ path: test.info().outputPath('menu-verrouille.png') });
    await chooseContextCommand(menu, 'Supprimer malgré le verrou');
    await expect.poll(async () => Object.keys(await locks(page, id)).sort()).toEqual(['Réservé', 'Une']);
    await undo(member);
    await expect.poll(() => locks(page, id)).toEqual({ Une: true, Deux: true, Réservé: true });

    for (const [command, message] of [['Zone', 'ne se range pas dans une zone'], ['Supprimer malgré le verrou', 'Seules les personnes qui animent']]) {
      await member.keyboard.press('Escape');
      await member.mouse.click(...there(260, 0), { button: 'right' });
      await chooseContextCommand(menu, command);
      await expect(toast(member)).toContainText(message);
      expect(await locks(page, id)).toEqual({ Une: true, Deux: true, Réservé: true });
    }
  } finally { await context.close(); }
});

test('l’animation réserve une image et un tableau, les déplace et supprime une zone sans déverrouiller ; un membre ne peut rien', async ({ page, browser }) => {
  await registerByApi(page, 'Animatrice');
  const zone = randomUUID();
  const table = `canevif/table\n${JSON.stringify([['Quoi', 'Qui'], ['Salle', 'Luc']])}`;
  const id = await centred(page, [shape('rect', 'Décor', -300), shape('table', table, -60, { w: 200 }),
    shape('frame', 'Zone', 260, { id: zone, w: 260, h: 220 }), shape('sticky', 'Dedans', 320, { y: 20, w: 100, h: 60, frameParentId: zone })]);
  const at = await middle(page);
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  const state = async () => { const now = await placed(page, id); return { decor: [now.Décor.x, now.Décor.y, now.Décor.locked], table: [now[table].x, now[table].y, now[table].locked] }; };
  const reserve = async () => {
    await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
  };
  await page.mouse.click(...at(-240, 0));
  await addToSelection(page, ...at(90, 0));
  await reserve();
  await expect.poll(state).toEqual({ decor: [-300, -60, true], table: [-60, -60, true] });
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(280, -73));
  await reserve();
  await expect.poll(async () => (await placed(page, id)).Zone.locked).toBe(true);
  await page.keyboard.press('Escape');

  // À la souris puis aux flèches, les deux objets avancent ensemble et restent réservés.
  await page.mouse.click(...at(-240, 0));
  await addToSelection(page, ...at(90, 0));
  await page.mouse.click(...at(-240, 0), { button: 'right' });
  await page.screenshot({ path: test.info().outputPath('menu-animation.png') });
  await chooseContextCommand(menu, 'Déplacer sans déverrouiller', 'Verrou');
  await page.screenshot({ path: test.info().outputPath('deplacement-libre.png') });
  await page.mouse.move(...at(-240, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-240, 60), { steps: 4 });
  await page.mouse.move(...at(-240, 140), { steps: 6 });
  await page.mouse.up();
  await expect.poll(state).toEqual({ decor: [-300, 80, true], table: [-60, 80, true] });
  await undo(page);
  await expect.poll(state).toEqual({ decor: [-300, -60, true], table: [-60, -60, true] });
  await page.getByTestId('board-canvas').press('Control+Shift+z');
  await expect.poll(state).toEqual({ decor: [-300, 80, true], table: [-60, 80, true] });
  await undo(page);
  await expect.poll(state).toEqual({ decor: [-300, -60, true], table: [-60, -60, true] });

  // Une zone part avec son contenu ; annuler rend les deux et le niveau du verrou.
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(280, -73), { button: 'right' });
  await chooseContextCommand(menu, 'Supprimer malgré le verrou');
  await expect.poll(async () => Object.keys(await placed(page, id)).sort()).toEqual(['Décor', table].sort());
  await undo(page);
  await expect.poll(async () => { const now = await placed(page, id); return [now.Zone?.locked, now.Dedans?.frameParentId]; }).toEqual([true, zone]);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    await grantByApi(page, id, await registerByApi(member, 'Membre'), 'editor');
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const there = await middle(member);
    for (const point of [there(-240, 0), there(280, -73)]) {
      await member.keyboard.press('Escape');
      await member.mouse.click(...point, { button: 'right' });
      const actions = member.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(actions).toBeVisible();
      await expect(actions.getByRole('menuitem', { name: 'Déplacer sans déverrouiller', exact: true })).toHaveCount(0);
      await member.keyboard.press('Escape');
      await member.getByTestId('board-canvas').press('Control+Shift+l');
      await expect(toast(member)).toContainText(/anim/u);
      await member.getByTestId('board-canvas').press('Delete');
    }
    const now = await placed(page, id);
    expect([now.Décor.locked, now.Zone.locked, now[table].locked]).toEqual([true, true, true]);
  } finally { await context.close(); }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath('animation-390.png') });
});
