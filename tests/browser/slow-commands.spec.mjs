import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, everythingConfirmed, openBoard, redoOf, undoOf, viewport } from './slow-support.mjs';
import { droppedCommand, registerByApi, writeAs } from './support.mjs';

test('trois annulations rapides pendant un enregistrement défont trois étapes, puis les boutons les rétablissent', async ({ page }) => {
  const { canvas, moved, receipts, settle, step, writes } = await openBoard(page);
  await step('Shift+ArrowRight', [10, 0]);
  await step('Shift+ArrowRight', [20, 0]);
  await step('Shift+ArrowDown', [20, 10]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  writes.length = 0;
  await step('Shift+ArrowDown', [20, 20]);
  for (let press = 0; press < 3; press++) await canvas.press('Control+z');
  // Rien ne part avant la réponse : l’étape à annuler n’est pas encore confirmée.
  await expect.poll(() => receipts.waiting()).toBeGreaterThan(0);
  expect(writes).toHaveLength(1);
  await settle(moved, [10, 0]);
  expect(writes).toHaveLength(4);

  // Un vrai clic : le bouton annonce l’attente, il prend quand même l’appui.
  const { x, y, width, height } = await redoOf(page).boundingBox();
  for (let press = 0; press < 3; press++) await page.mouse.click(x + width / 2, y + height / 2);
  await settle(moved, [20, 20]);
  expect(writes).toHaveLength(7);
});

test('une action faite après une annulation retenue garde sa place dans l’ordre', async ({ page }) => {
  const { canvas, moved, receipts, settle, step } = await openBoard(page);
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await step('Shift+ArrowDown', [10, 10]);
  await canvas.press('Control+z');
  await canvas.press('Shift+ArrowLeft');
  await canvas.press('Shift+ArrowLeft');
  await settle(moved, [-10, 0]);
  // L’historique suit le même ordre : les deux pas vers la gauche, puis le premier pas à droite.
  for (const expected of [[0, 0], [10, 0], [0, 0]]) {
    await canvas.press('Control+z');
    await settle(moved, expected);
  }
});

test('verrouiller, dupliquer et supprimer pendant un enregistrement ne se perdent pas', async ({ page }) => {
  const { canvas, count, each, left, moved, pick, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+Shift+l');
  await settle(() => each('locked'), [true, true]);
  await canvas.press('Control+Shift+l');
  await settle(() => each('locked'), [false, false]);

  await canvas.press('Shift+ArrowRight');
  await canvas.press('Control+d');
  await settle(count, 5);
  await canvas.press('Control+z');
  await settle(count, 3);
  expect(await moved()).toEqual([20, 0]);

  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  await pick(left);
  receipts.hold();
  await canvas.press('Shift+ArrowLeft');
  await canvas.press('Delete');
  await settle(count, 1);
  await canvas.press('Control+z');
  await settle(count, 3);
  expect(await moved()).toEqual([10, 0]);
});

test('deux duplications rapides copient la copie, comme sur un réseau instantané', async ({ page }) => {
  const { canvas, count, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+d');
  await canvas.press('Control+d');
  await settle(count, 7);
  // La dernière copie est choisie : la supprimer laisse les cinq notes d’avant, et une annulation la rend.
  await canvas.press('Delete');
  await settle(count, 5);
  await canvas.press('Control+z');
  await settle(count, 7);
});

test('un style copié s’applique à un objet encore en cours d’enregistrement', async ({ page }) => {
  const { apart, canvas, each, left, pick, receipts, settle, step } = await openBoard(page);
  await pick(apart);
  await canvas.press('Control+Alt+c');
  await expect(page.getByText('Style copié.', { exact: true })).toBeVisible();
  await pick(left);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+Alt+v');
  await settle(() => each('fill'), ['#cbdcfa', '#cbdcfa']);
});

test('un groupe glissé avant la réponse précédente arrive là où il est déposé, puis se remet en place en deux temps', async ({ page }) => {
  const { at, canvas, left, moved, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowDown', [0, 10]);
  await page.mouse.move(...at(left.x + 70, left.y + 90));
  await page.mouse.down();
  await page.mouse.move(...at(left.x + 70, left.y + 190), { steps: 5 });
  await page.mouse.up();
  await settle(moved, [0, 110]);
  await canvas.press('Control+z');
  await settle(moved, [0, 10]);
  await canvas.press('Control+z');
  await settle(moved, [0, 0]);
});

test('une flèche tenue avance d’autant de pas que de répétitions, en peu d’écritures', async ({ page }) => {
  const { canvas, moved, receipts, settle, step, writes } = await openBoard(page);
  receipts.hold();
  writes.length = 0;
  await step('ArrowRight', [1, 0]);
  await canvas.focus();
  for (let repeat = 0; repeat < 10; repeat++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await settle(moved, [11, 0]);
  expect(writes.length).toBeLessThanOrEqual(3);
});

test('choisir un autre objet abandonne la commande retenue, avec un message', async ({ page }) => {
  const { apart, canvas, count, moved, pick, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Delete');
  await pick(apart);
  await expect(page.getByText('Commande non appliquée : la sélection a changé entre-temps.', { exact: true })).toBeVisible();
  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  expect(await count()).toBe(3);
  await canvas.press('Control+z');
  await settle(moved, [0, 0]);
});

test('sans réponse pendant huit secondes, les commandes retenues sont abandonnées et annoncées', async ({ page }) => {
  const { canvas, moved, receipts, step, writes } = await openBoard(page);
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await step('Shift+ArrowDown', [10, 10]);
  await canvas.press('Control+z');
  await canvas.press('Control+z');
  await expect(droppedCommand(page)).toBeVisible({ timeout: 12_000 });
  writes.length = 0;
  receipts.resume();
  // Elles ne partent pas non plus quand la réponse arrive enfin.
  await expect(undoOf(page)).toBeEnabled();
  expect(writes).toEqual([]);
  expect(await moved()).toEqual([10, 10]);
});

test('une action refusée par le serveur n’en fait annuler aucune autre', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { canvas, id, noted, receipts, right, step } = await openBoard(page, member);
    await step('Shift+ArrowRight', [10, 0]);
    await expect(undoOf(page)).toBeEnabled();
    receipts.hold();
    // Bruno supprime une note du groupe ; la page d’Anne ne le sait pas encore.
    await guest.goto('/');
    await writeAs(guest, id, { kind: 'delete', objectId: right.id });
    await expect.poll(() => noted('Droite')).toBeUndefined();
    await canvas.press('Shift+ArrowDown');
    await canvas.press('Control+z');
    receipts.resume();
    await expect(page.getByText(/Annulation sans effet : l’action visée n’a pas été enregistrée\./u)).toBeVisible();
    await expect(undoOf(page)).toBeEnabled();
    const { x, y } = await noted('Gauche');
    expect([x, y]).toEqual([-290, 0]);
  } finally { await peer.close(); }
});

test('avec deux comptes, chacun n’annule que ses actions et un verrou retenu ne tombe pas sur une note modifiée', async ({ browser, page }) => {
  const peer = await browser.newContext({ viewport });
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, at, canvas, each, id, left, moved, noted, receipts, settle, step } = await openBoard(page, member);
    await guest.goto('/?board=' + id);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    const theirs = guest.getByTestId('board-canvas');
    receipts.hold();
    await step('Shift+ArrowRight', [10, 0]);
    await canvas.press('Control+z');
    // Bruno déplace sa note pendant que l’annulation d’Anne attend.
    await guest.mouse.click(...at(apart.x + 60, apart.y + 90));
    await theirs.press('Shift+ArrowDown');
    await expect.poll(async () => (await noted('À part')).y).toBe(10);
    await settle(moved, [0, 0]);
    receipts.resume();
    // Désactivé, et non occupé : tout est confirmé et Anne n’a plus rien à annuler.
    await expect(undoOf(page)).toHaveJSProperty('disabled', true);
    await canvas.press('Control+z');
    await step('Shift+ArrowDown', [0, 10]);
    await expect(undoOf(page)).toBeEnabled();
    expect((await noted('À part')).y).toBe(10);

    // Bruno, puis Anne : son verrou attend une confirmation qui arrive après le changement de Bruno.
    receipts.hold();
    await guest.mouse.click(...at(left.x + 60, left.y + 90));
    await theirs.press('Shift+ArrowRight');
    await expect.poll(async () => (await moved())[0]).toBe(10);
    await step('Shift+ArrowDown', [0, 20]);
    await canvas.press('Control+Shift+l');
    receipts.resume();
    await expect(page.getByText('Commande non appliquée : une autre personne a modifié cet objet entre-temps.', { exact: true })).toBeVisible();
    expect((await each('locked')).some(Boolean)).toBe(false);
  } finally { await peer.close(); }
});

test('« Annuler » garde son aspect pendant les enregistrements', async ({ page }) => {
  const { canvas, moved, receipts, settle, step } = await openBoard(page);
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  await undoOf(page).evaluate(target => {
    const looks = window.undoLooks = new Set();
    const watch = () => {
      const { color, opacity, cursor } = getComputedStyle(target);
      looks.add([target.disabled, color, opacity, cursor].join(' '));
      requestAnimationFrame(watch);
    };
    watch();
  });
  receipts.hold();
  for (const [key, expected] of [['Shift+ArrowRight', [20, 0]], ['Shift+ArrowDown', [20, 10]], ['Shift+ArrowLeft', [10, 10]]]) {
    await canvas.press(key);
    await settle(moved, expected);
  }
  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  expect(await page.evaluate(() => [...window.undoLooks])).toHaveLength(1);
});

test('le niveau de verrou choisi pendant que le verrou s’enregistre est appliqué, et son menu reste ouvert', async ({ page }) => {
  const { apart, canvas, id, noted, pick, receipts, settle } = await openBoard(page);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const mode = async () => (await (await page.request.get(`/api/boards/${id}/object-lock/${apart.id}`, { headers: { 'X-MonApp-Account': user.id } })).json()).mode;
  const level = name => page.getByRole('menu', { name: 'Options de verrouillage', exact: true }).getByRole('menuitemradio', { name, exact: true });
  await pick(apart);
  receipts.hold();
  await canvas.press('Control+Shift+l');
  await expect.poll(async () => (await noted('À part')).locked).toBe(true);
  // La page montre encore une note libre : le choix attend le verrou.
  await button(page, 'Options de verrouillage').click();
  await level('Seuls les animateurs peuvent déverrouiller').click();
  await settle(mode, 'facilitator');
  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(mode).toBe('ordinary');
  await canvas.press('Control+z');
  await expect.poll(mode).toBe('open');
  await expect(button(page, 'Verrouiller la note')).toBeVisible();
  await everythingConfirmed(page);

  receipts.hold();
  await canvas.press('Control+Shift+l');
  await expect.poll(mode).toBe('ordinary');
  await button(page, 'Options de verrouillage').click();
  await expect(level('Tout membre peut déverrouiller')).toBeVisible();
  receipts.resume();
  await expect(button(page, 'Déverrouiller la note')).toBeVisible();
  await level('Seuls les animateurs peuvent déverrouiller').click();
  await expect.poll(mode).toBe('facilitator');
});

test('couper puis coller pendant un enregistrement gardent leur ordre', async ({ page }) => {
  const { canvas, count, left, noted, receipts, settle, step } = await openBoard(page);
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+x');
  await canvas.press('Control+v');
  const copy = async () => {
    const { id } = await noted('Gauche') ?? {};
    return id && id !== left.id ? await count() : undefined;
  };
  await settle(copy, 3);
  // Deux étapes, dans cet ordre : le collage part d’abord, la coupe ensuite.
  await canvas.press('Control+z');
  await settle(count, 1);
  await canvas.press('Control+z');
  await settle(async () => (await noted('Gauche'))?.id, left.id);
});

test('copier une forme mise en forme reste possible pendant qu’une annulation s’enregistre', async ({ page }) => {
  const shape = { id: randomUUID(), type: 'rect', text: 'Plan visible', x: 20, y: -300, w: 230, h: 140 };
  const format = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 4, bold: true }] } };
  const { at, canvas, count, receipts, settle } = await openBoard(page, undefined, [shape], [{ objectId: shape.id, format }]);
  const copy = () => canvas.evaluate(element => {
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return data.getData('text/plain');
  });
  await page.mouse.click(...at(135, -230));
  await canvas.press('ControlOrMeta+d');
  await expect.poll(count).toBe(5);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await canvas.press('ControlOrMeta+z');
  await expect.poll(count).toBe(4);
  // Le double est encore affiché : la suppression en route ne change pas son texte.
  expect(await copy()).toContain('Plan visible');
  await settle(count, 4);
});

test('annuler après une suppression qui attend encore un choix ne défait pas l’action d’avant', async ({ page }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'Idées', x: -320, y: -300, w: 500, h: 260, fill: '#ffffff' };
  const inside = { id: randomUUID(), type: 'sticky', text: 'Dedans', x: -280, y: -260, w: 120, h: 120, frameParentId: area.id };
  const { at, canvas, count, noted, receipts } = await openBoard(page, undefined, [area, inside]);
  const place = async () => (await noted(undefined, area.id)).x;
  await page.mouse.click(...at(area.x + 420, area.y + 60));
  receipts.hold();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(place).toBe(area.x + 10);
  await canvas.press('Delete');
  await canvas.press('Control+z');
  receipts.resume();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Annulation sans effet : l’action visée n’a pas été enregistrée.', { exact: true })).toBeVisible();
  expect([await place(), await count()]).toEqual([area.x + 10, 5]);
});

test('une annulation retenue ne défait pas ce qu’une autre personne vient de changer', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, canvas, id, left, noted, pick, receipts, step } = await openBoard(page, member);
    await guest.goto('/');
    receipts.hold();
    await step('Shift+ArrowDown', [0, 10]);
    await writeAs(guest, id, { kind: 'update', objectId: left.id, patch: { x: left.x, y: 200 } });
    await pick(apart);
    await canvas.press('Shift+ArrowRight');
    await expect.poll(async () => (await noted('À part')).x).toBe(apart.x + 10);
    // Anne défait ses deux actions sans savoir que Bruno a déplacé « Gauche » entre-temps.
    await canvas.press('Control+z');
    await canvas.press('Control+z');
    receipts.resume();
    await expect(page.getByText('Commande non appliquée : une autre personne a modifié cet objet entre-temps.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await noted('À part')).x).toBe(apart.x);
    expect([(await noted('Gauche')).y, (await noted('Droite')).y]).toEqual([200, 10]);
  } finally { await peer.close(); }
});

test('annuler vise la ligne que l’on vient d’ajouter, même si le tableau relit encore ses colonnes', async ({ page }) => {
  const table = { id: randomUUID(), type: 'table', x: -160, y: -260, w: 320, h: 120, text: `monapp-table/1\n${JSON.stringify([['Tâche', 'Fin'], ['Cadrer', 'Jeudi']])}` };
  const { apart, at, canvas, noted, pick } = await openBoard(page, undefined, [table]);
  const rows = async () => JSON.parse((await noted(undefined, table.id)).text.split('\n')[1]).length;
  const place = async () => (await noted('À part')).x;
  await pick(apart);
  await canvas.press('Shift+ArrowRight');
  await expect.poll(place).toBe(apart.x + 10);
  await everythingConfirmed(page);
  // Chaque lecture des colonnes attend que l’essai la laisse passer.
  let open;
  const gate = new Promise(resolve => { open = resolve; });
  let read = 0;
  await page.route(url => url.pathname.includes('/table-fields/'), async route => { read++; await gate; await route.continue(); });
  await page.mouse.click(...at(table.x + 40, table.y + 20));
  await button(page, 'Lignes et colonnes').click();
  await page.getByRole('menuitem', { name: 'Insérer une ligne au-dessous', exact: true }).click();
  await expect.poll(() => read).toBeGreaterThan(0);
  await canvas.press('Control+z');
  open();
  await expect(redoOf(page)).toBeEnabled();
  expect([await rows(), await place()]).toEqual([2, apart.x + 10]);
  await canvas.press('Control+Shift+z');
  await expect.poll(rows).toBe(3);
  await expect(undoOf(page)).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(rows).toBe(2);
  await expect(undoOf(page)).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(place).toBe(apart.x);
});
