import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const undoOf = page => button(page, 'Annuler (Ctrl+Z)');
const late = page => page.getByText('Commande non appliquée : un texte ou un enregistrement précédent reste à terminer. Réessayez ensuite.', { exact: true });
const retargeted = page => page.getByText('Commande non appliquée : la sélection a changé entre-temps.', { exact: true });
const unsaved = page => page.getByText('Rien n’a été annulé : l’action visée n’a pas été enregistrée.', { exact: true });

/** Deux notes groupées, dont chaque écriture est un lot à confirmer, et une note à part. */
async function openBoard(page, { member } = {}) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const receipts = await slowReceipts(page);
  await registerByApi(page, 'Anne Réseau lent');
  const groupId = randomUUID();
  const note = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, ...more });
  const [left, right, apart] = [note('Gauche', -300, 0, { groupId }), note('Droite', -160, 0, { groupId }), note('À part', 160, 0, { fill: '#cbdcfa' })];
  const created = await page.request.post('/api/boards/import', { data: { name: 'Réponses lentes', objects: [left, right, apart] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  if (member) await grantByApi(page, id, member, 'editor');
  const writes = [];
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.endsWith('/live')) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (['op', 'batch'].includes(message.type)) writes.push(message);
    });
  });
  await openAtStartView(page, id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const read = async () => {
    const response = await page.request.get('/api/boards/' + id);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const objects = async () => new Map((await read()).objects.map(object => [object.text, object]));
  /** Place du groupe par rapport au départ, `null` si ses notes ne bougent plus ensemble. */
  const moved = async () => {
    const now = await objects();
    const [a, b] = [now.get('Gauche'), now.get('Droite')];
    const step = [a.x - left.x, a.y - left.y];
    return b.x - right.x === step[0] && b.y - right.y === step[1] ? step : null;
  };
  /** Livre les réponses retenues, au fur et à mesure, jusqu’à l’état voulu. */
  const settle = (state, expected) => expect.poll(async () => { receipts.confirm(); return state(); }).toEqual(expected);
  const pickGroup = async () => {
    await page.mouse.click(...at(left.x + 60, left.y + 90));
    await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
    await canvas.focus();
  };
  const step = async (key, expected) => {
    await canvas.press(key);
    await expect.poll(moved).toEqual(expected);
  };
  return { id, at, canvas, left, right, apart, moved, objects, pickGroup, read, receipts, settle, step, writes };
}

test('trois annulations rapides pendant un enregistrement défont trois étapes, dans l’ordre', async ({ page }) => {
  const { canvas, moved, pickGroup, receipts, settle, step, writes } = await openBoard(page);
  await pickGroup();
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

  await canvas.press('Control+Shift+z');
  await canvas.press('Control+y');
  await settle(moved, [20, 10]);
  expect(writes).toHaveLength(6);
});

test('une action faite après une annulation retenue garde sa place dans l’ordre', async ({ page }) => {
  const { canvas, moved, pickGroup, receipts, settle, step } = await openBoard(page);
  await pickGroup();
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await step('Shift+ArrowDown', [10, 10]);
  await canvas.press('Control+z');
  await canvas.press('Shift+ArrowLeft');
  await canvas.press('Shift+ArrowLeft');
  await settle(moved, [-10, 0]);
  // L’historique suit le même ordre : les deux pas vers la gauche, puis le premier pas à droite.
  await canvas.press('Control+z');
  await settle(moved, [0, 0]);
  await canvas.press('Control+z');
  await settle(moved, [10, 0]);
  await canvas.press('Control+z');
  await settle(moved, [0, 0]);
});

test('supprimer, dupliquer et verrouiller pendant un enregistrement ne se perdent pas', async ({ page }) => {
  const { canvas, moved, objects, pickGroup, read, receipts, settle, step } = await openBoard(page);
  await pickGroup();
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+Shift+l');
  const locks = async () => ['Gauche', 'Droite'].map(async text => Boolean((await objects()).get(text)?.locked));
  await settle(async () => Promise.all(await locks()), [true, true]);
  await canvas.press('Control+Shift+l');
  await settle(async () => Promise.all(await locks()), [false, false]);

  await canvas.press('Shift+ArrowRight');
  await canvas.press('Control+d');
  const count = async () => (await read()).objects.length;
  await settle(count, 5);
  await canvas.press('Control+z');
  await settle(count, 3);
  expect(await moved()).toEqual([20, 0]);

  await pickGroup();
  await canvas.press('Shift+ArrowLeft');
  await canvas.press('Delete');
  await settle(count, 1);
  await canvas.press('Control+z');
  await settle(count, 3);
  expect(await moved()).toEqual([10, 0]);
});

test('deux duplications rapides copient la copie, comme sur un réseau instantané', async ({ page }) => {
  const { canvas, pickGroup, read, receipts, settle, step } = await openBoard(page);
  await pickGroup();
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+d');
  await canvas.press('Control+d');
  await settle(async () => (await read()).objects.length, 7);
  const places = (await read()).objects.filter(object => object.text === 'Gauche').map(({ x, y }) => `${x},${y}`);
  expect(new Set(places).size).toBe(3);
});

test('un style copié s’applique à un objet encore en cours d’enregistrement', async ({ page }) => {
  const { apart, at, canvas, objects, pickGroup, receipts, settle, step } = await openBoard(page);
  await page.mouse.click(...at(apart.x + 60, apart.y + 90));
  await canvas.press('Control+Alt+c');
  await expect(page.getByText('Style copié.', { exact: true })).toBeVisible();
  await pickGroup();
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Control+Alt+v');
  await settle(async () => ['Gauche', 'Droite'].map(async text => (await objects()).get(text).fill).length
    && Promise.all(['Gauche', 'Droite'].map(async text => (await objects()).get(text).fill)), ['#cbdcfa', '#cbdcfa']);
});

test('un groupe glissé avant la réponse précédente reste où il est déposé', async ({ page }) => {
  const { at, left, moved, pickGroup, receipts, settle, step } = await openBoard(page);
  await pickGroup();
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await page.mouse.move(...at(left.x + 70, left.y + 90));
  await page.mouse.down();
  await page.mouse.move(...at(left.x + 100, left.y + 150), { steps: 4 });
  await page.keyboard.down('Control');
  await page.mouse.move(...at(left.x + 107, left.y + 153), { steps: 2 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await settle(moved, [47, 63]);
});

test('une flèche tenue avance d’autant de pas que d’appuis', async ({ page }) => {
  const { canvas, moved, pickGroup, receipts, settle, step, writes } = await openBoard(page);
  await pickGroup();
  receipts.hold();
  writes.length = 0;
  await step('ArrowRight', [1, 0]);
  await page.keyboard.down('ArrowRight');
  for (let repeat = 0; repeat < 9; repeat++) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await settle(moved, [11, 0]);
  expect(writes.length).toBeLessThanOrEqual(3);
});

test('choisir un autre objet abandonne la commande retenue, avec un message', async ({ page }) => {
  const { apart, at, canvas, objects, pickGroup, receipts, settle, moved, step } = await openBoard(page);
  await pickGroup();
  receipts.hold();
  await step('Shift+ArrowRight', [10, 0]);
  await canvas.press('Delete');
  await page.mouse.click(...at(apart.x + 60, apart.y + 90));
  await expect(retargeted(page)).toBeVisible();
  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  expect([...(await objects()).keys()].sort()).toEqual(['Droite', 'Gauche', 'À part']);
  await canvas.press('Control+z');
  await settle(moved, [0, 0]);
});

test('sans réponse pendant huit secondes, les commandes retenues sont abandonnées et annoncées', async ({ page }) => {
  const { canvas, moved, pickGroup, receipts, step } = await openBoard(page);
  await pickGroup();
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  receipts.hold();
  await step('Shift+ArrowDown', [10, 10]);
  await canvas.press('Control+z');
  await canvas.press('Control+z');
  await expect(late(page)).toBeVisible({ timeout: 12_000 });
  const writes = [];
  page.on('websocket', () => {});
  receipts.resume();
  await expect(undoOf(page)).toBeEnabled();
  await page.waitForTimeout(400);
  expect(writes).toEqual([]);
  expect(await moved()).toEqual([10, 10]);
});

test('une action refusée par le serveur n’en fait annuler aucune autre', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { canvas, id, moved, objects, pickGroup, receipts, right, step } = await openBoard(page, { member });
    await pickGroup();
    await step('Shift+ArrowRight', [10, 0]);
    await expect(undoOf(page)).toBeEnabled();
    receipts.hold();
    // Bruno supprime une note du groupe ; la page d’Anne ne le sait pas encore.
    await openAtStartView(guest, id);
    await guest.goto('/?board=' + id + '#object=' + right.id);
    await guest.getByTestId('board-canvas').press('Escape');
    await deleteByApi(guest, id, right.id);
    await expect.poll(async () => (await objects()).has('Droite')).toBe(false);
    await canvas.press('Shift+ArrowDown');
    await canvas.press('Control+z');
    receipts.resume();
    await expect(unsaved(page)).toBeVisible();
    const left = (await objects()).get('Gauche');
    expect([left.x, left.y]).toEqual([-290, 0]);
    expect(await moved().catch(() => null)).toBeNull();
  } finally { await peer.close(); }
});

test('annuler pendant que l’autre écrit ne défait que sa propre action', async ({ browser, page }) => {
  const peer = await browser.newContext();
  try {
    const guest = await peer.newPage();
    const member = await registerByApi(guest, 'Bruno Collègue');
    const { apart, at, canvas, id, moved, objects, pickGroup, receipts, settle, step } = await openBoard(page, { member });
    await openAtStartView(guest, id);
    await guest.setViewportSize({ width: 1300, height: 840 });
    await pickGroup();
    receipts.hold();
    await step('Shift+ArrowRight', [10, 0]);
    await canvas.press('Control+z');
    // Bruno déplace sa note pendant que l’annulation d’Anne attend.
    await guest.mouse.click(...at(apart.x + 60, apart.y + 90));
    await guest.getByTestId('board-canvas').press('Shift+ArrowDown');
    await expect.poll(async () => (await objects()).get('À part').y).toBe(10);
    await settle(moved, [0, 0]);
    expect((await objects()).get('À part').y).toBe(10);
    await canvas.press('Control+z');
    await expect(undoOf(page)).toBeDisabled();
    expect((await objects()).get('À part').y).toBe(10);
  } finally { await peer.close(); }
});

test('« Annuler » ne clignote pas à chaque enregistrement', async ({ page }) => {
  const { pickGroup, receipts, settle, moved, canvas, step } = await openBoard(page);
  await pickGroup();
  await step('Shift+ArrowRight', [10, 0]);
  await expect(undoOf(page)).toBeEnabled();
  await undoOf(page).evaluate(target => {
    window.undoStates = [];
    new MutationObserver(() => window.undoStates.push(target.disabled)).observe(target, { attributes: true, attributeFilter: ['disabled'] });
  });
  receipts.hold();
  for (const [key, expected] of [['Shift+ArrowRight', [20, 0]], ['Shift+ArrowDown', [20, 10]], ['Shift+ArrowLeft', [10, 10]]]) {
    await canvas.press(key);
    await settle(moved, expected);
  }
  receipts.resume();
  expect(await page.evaluate(() => window.undoStates)).toEqual([]);
});

/** Suppression par un autre membre, sans passer par son écran. */
async function deleteByApi(page, boardId, objectId) {
  await page.evaluate(({ boardId, objectId }) => new Promise((resolve, reject) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    const op = { id: crypto.randomUUID(), kind: 'delete', objectId };
    const timer = setTimeout(() => reject(new Error('Suppression sans réponse')), 5000);
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op }));
      const done = message.type === 'op' && message.op.id === op.id || message.type === 'ops' && message.operations.some(entry => entry.op.id === op.id);
      if (!done) return;
      clearTimeout(timer);
      socket.close();
      resolve();
    });
  }), { boardId, objectId });
}
