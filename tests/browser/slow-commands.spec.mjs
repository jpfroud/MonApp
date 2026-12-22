import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { droppedCommand, grantByApi, openAtStartView, registerByApi, slowReceipts } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const undoOf = page => button(page, 'Annuler (Ctrl+Z)');
const redoOf = page => button(page, 'Rétablir (Ctrl+Maj+Z)');
const viewport = { width: 1300, height: 840 };
const group = ['Gauche', 'Droite'];

/** Deux notes groupées, dont chaque écriture est un lot à confirmer, et une note à part. */
async function openBoard(page, member) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const writes = [];
  const receipts = await slowReceipts(page, message => { if (message.type.startsWith('op')) writes.push(message); });
  await registerByApi(page, 'Anne Réseau lent');
  const groupId = randomUUID();
  const note = (text, x, more) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 120, h: 120, ...more });
  const [left, right, apart] = [note('Gauche', -300, { groupId }), note('Droite', -160, { groupId }), note('À part', 160, { fill: '#cbdcfa' })];
  const created = await page.request.post('/api/boards/import', { data: { name: 'Réponses lentes', objects: [left, right, apart] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  if (member) await grantByApi(page, id, member, 'editor');
  await openAtStartView(page, id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const read = async () => {
    const response = await page.request.get('/api/boards/' + id);
    expect(response.status()).toBe(200);
    return (await response.json()).objects;
  };
  const count = async () => (await read()).length;
  const noted = async text => (await read()).find(object => object.text === text);
  const each = async field => {
    const objects = await read();
    return group.map(text => objects.find(object => object.text === text)[field] ?? null);
  };
  /** Déplacement du groupe depuis le départ. */
  const moved = async () => {
    const objects = await read();
    const [a, b] = group.map(text => objects.find(object => object.text === text));
    expect([b.x - right.x, b.y - right.y]).toEqual([a.x - left.x, a.y - left.y]);
    return [a.x - left.x, a.y - left.y];
  };
  /** Livre les réponses retenues, au fur et à mesure, jusqu’à l’état voulu. */
  const settle = (state, expected) => expect.poll(async () => { receipts.confirm(); return state(); }).toEqual(expected);
  const pick = async object => {
    await page.mouse.click(...at(object.x + 60, object.y + 90));
    await canvas.focus();
  };
  const step = async (key, expected) => {
    await canvas.press(key);
    await expect.poll(moved).toEqual(expected);
  };
  await pick(left);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  return { id, apart, at, canvas, count, each, left, moved, noted, pick, receipts, right, settle, step, writes };
}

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
  await settle(async () => (await moved())[1] > 60, true);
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
    await deleteFrom(guest, id, right.id);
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
    await expect(undoOf(page)).toBeDisabled();
    await canvas.press('Control+z');
    expect((await noted('À part')).y).toBe(10);

    receipts.hold();
    await step('Shift+ArrowDown', [0, 10]);
    await canvas.press('Control+Shift+l');
    await guest.mouse.click(...at(left.x + 60, left.y + 90));
    await theirs.press('Shift+ArrowDown');
    await expect.poll(moved).toEqual([0, 20]);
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

/** Suppression par un autre membre, depuis son compte mais sans passer par son écran. */
async function deleteFrom(page, boardId, objectId) {
  await page.evaluate(({ boardId, objectId }) => new Promise((resolve, reject) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    const op = { id: crypto.randomUUID(), kind: 'delete', objectId };
    const timer = setTimeout(() => reject(new Error('Suppression sans réponse')), 5000);
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op }));
      if (message.op?.id !== op.id && !message.operations?.some(entry => entry.op.id === op.id)) return;
      clearTimeout(timer);
      socket.close();
      resolve();
    });
  }), { boardId, objectId });
}
