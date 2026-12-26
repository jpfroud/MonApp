import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const select = (view, name) => view.getByRole('combobox', { name, exact: true });
const player = page => page.getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screen = page => player(page).locator('.prototype-player__screen');
const inspector = page => page.getByRole('group', { name: 'Interaction du prototype', exact: true });
const checkbox = (page, object) => screen(page).getByRole('checkbox', { name: object.text, exact: true });

async function seed(owner, { compound = false } = {}) {
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 360, h: 250, text: 'Préparer la commande' };
  const second = { ...first, id: randomUUID(), x: 500, text: 'Choisir la livraison' };
  const checked = { ...first, id: randomUUID(), x: 1000, text: 'Livraison et rappel' };
  const fallback = { ...first, id: randomUUID(), x: 1500, text: 'Commande standard' };
  const reminder = { id: randomUUID(), type: 'rect', x: 44, y: 52, w: 188, h: 50, text: 'Ajouter un rappel',
    prototypeControl: 'checkbox', frameParentId: first.id };
  const delivery = { ...reminder, id: randomUUID(), x: 544, text: 'Inclure la livraison', frameParentId: second.id };
  const next = { id: randomUUID(), type: 'rect', x: 44, y: 135, w: 188, h: 50, text: 'Continuer vers la livraison',
    prototypeTargetId: second.id, frameParentId: first.id };
  const singleBranch = { checkboxId: reminder.id, checkedTargetId: checked.id, uncheckedTargetId: fallback.id };
  const compoundBranch = { ...singleBranch, andCheckboxId: delivery.id };
  const source = { ...next, id: randomUUID(), x: 544, text: 'Confirmer la commande', frameParentId: second.id,
    prototypeTargetId: null, prototypeBranch: compound ? compoundBranch : singleBranch };
  const objects = [first, second, checked, fallback, reminder, delivery, next, source];
  const response = await owner.request.post('/api/boards/import', { data: { name: 'Commande conditionnelle', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  return { id: board.id, first, second, checked, fallback, reminder, delivery, next, source, singleBranch, compoundBranch, objects };
}

async function boardState(owner, id) {
  const response = await owner.request.get('/api/boards/' + id);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function routing(owner, setup) {
  const { revision, objects } = await boardState(owner, setup.id);
  const source = objects.find(object => object.id === setup.source.id);
  return { revision, branch: source.prototypeBranch ?? null };
}

async function openBoard(page, id, hash = '') {
  await page.goto('/?board=' + id + hash);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function expectScreen(page, frame) {
  const view = player(page);
  await expect(select(view, 'Écran du prototype')).toHaveValue(frame.id);
  await expect(view.getByRole('heading', { name: frame.text, exact: true })).toBeVisible();
  await expect(screen(page).getByRole('img', { name: 'Aperçu de l’écran ' + frame.text, exact: true }))
    .toHaveAttribute('src', /^blob:/u);
}

async function playCombinations(page, setup, touch) {
  const activate = control => touch ? control.tap() : control.press('Enter');
  const check = control => touch ? control.tap() : control.press('Space');
  for (const [reminder, delivery] of [[false, false], [false, true], [true, false], [true, true]]) {
    await expectScreen(page, setup.first);
    const first = checkbox(page, setup.reminder);
    await expect(first).not.toBeChecked();
    if (reminder) await check(first);
    await expect(first).toBeChecked({ checked: reminder });
    await activate(button(screen(page), setup.next.text));

    await expectScreen(page, setup.second);
    const second = checkbox(page, setup.delivery);
    await expect(second).not.toBeChecked();
    if (delivery) await check(second);
    await expect(second).toBeChecked({ checked: delivery });
    if (reminder && delivery && !touch) {
      const links = player(page).locator('.prototype-player__links');
      await links.locator('summary').press('Enter');
      await button(links, setup.source.text).press('Space');
    } else {
      await activate(button(screen(page), setup.source.text));
    }
    await expectScreen(page, reminder && delivery ? setup.checked : setup.fallback);
    await activate(button(player(page), 'Recommencer le prototype'));
  }
  await expectScreen(page, setup.first);
  await expect(checkbox(page, setup.reminder)).not.toBeChecked();
}

test('an author saves both cases once and each reader plays the four combinations independently', async ({ page, browser, baseURL }) => {
  const [desktop, phone] = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL, viewport: { width: 390, height: 800 }, hasTouch: true }),
  ]);
  try {
    const [reader, other] = await Promise.all([desktop.newPage(), phone.newPage()]);
    const [, readerEmail, otherEmail] = await Promise.all([
      registerByApi(page, 'Autrice de la commande'), registerByApi(reader, 'Lectrice clavier'), registerByApi(other, 'Lecteur tactile'),
    ]);
    const setup = await seed(page);
    for (const email of [readerEmail, otherEmail]) await grantByApi(page, setup.id, email, 'viewer');
    await openBoard(page, setup.id, '#object=' + setup.source.id);
  await showObjectProperties(page);
    const group = inspector(page);
    await showObjectProperties(page);
    await expect(group).toBeVisible();
    const before = await routing(page, setup);
    expect(before.branch).toEqual(setup.singleBranch);

    await button(group, 'Modifier la condition').click();
    await expect(select(group, 'Case à vérifier')).toHaveValue(setup.reminder.id);
    await select(group, 'Deuxième case de la condition').selectOption(setup.delivery.id);
    await expect(select(group, 'Écran si les deux cases sont cochées')).toHaveValue(setup.checked.id);
    await expect(select(group, 'Écran sinon')).toHaveValue(setup.fallback.id);
    expect(await routing(page, setup)).toEqual(before);
    await button(group, 'Appliquer').press('Enter');
    const written = { revision: before.revision + 1, branch: setup.compoundBranch };
    await expect.poll(() => routing(page, setup)).toEqual(written);

    await Promise.all([reader, other].map(view => openBoard(view, setup.id, '#prototype=' + setup.first.id)));
    await Promise.all([reader, other].map(view => expectScreen(view, setup.first)));
    const localChoice = checkbox(reader, setup.reminder);
    await localChoice.press('Space');
    await expect(localChoice).toBeChecked();
    await expect(checkbox(other, setup.reminder)).not.toBeChecked();
    await localChoice.press('Space');

    await playCombinations(reader, setup, false);
    await playCombinations(other, setup, true);
    expect(await routing(page, setup)).toEqual(written);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => routing(page, setup)).toEqual({ revision: before.revision + 2, branch: setup.singleBranch });
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(() => routing(page, setup)).toEqual({ revision: before.revision + 3, branch: setup.compoundBranch });
  } finally {
    await Promise.all([desktop.close(), phone.close()]);
  }
});

function clipboardEvent(canvas, action, entries = []) {
  return canvas.evaluate((surface, { action, entries }) => {
    const data = new DataTransfer();
    for (const [mime, content] of entries) data.setData(mime, content);
    const event = new ClipboardEvent(action, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
    return { handled: event.defaultPrevented, entries: Array.from(data.types, mime => [mime, data.getData(mime)]) };
  }, { action, entries });
}

async function interruptFirstPasteConfirmation(page, id) {
  const attempts = [];
  const held = [];
  let connection = 0;
  let active;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${id}/live`, downstream => {
    const number = ++connection;
    active = downstream;
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op-batch-create') attempts.push({ number, message });
      upstream.send(wire);
    });
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const firstAttempt = attempts[0]?.message;
      if (number === 1 && firstAttempt && message.type === 'ops'
        && message.operations.some(({ op }) => firstAttempt.operations.some(sent => sent.id === op.id))) {
        held.push(...message.operations);
        return;
      }
      downstream.send(wire);
    });
  });
  return { attempts, held, disconnect: () => active.close({ code: 4001, reason: 'Lien de recette interrompu' }) };
}

test('clipboard copies remap both cases, retry after a lost confirmation, and detach a partial condition', async ({ page }) => {
  await registerByApi(page, 'Propriétaire du prototype copiable');
  const setup = await seed(page, { compound: true });
  const completeId = await createBoardByApi(page, 'Copie complète');
  const partialId = await createBoardByApi(page, 'Copie partielle');
  const before = await boardState(page, setup.id);
  const beforePaste = await boardState(page, completeId);
  const relay = await interruptFirstPasteConfirmation(page, completeId);
  const canvas = page.getByTestId('board-canvas');

  await openBoard(page, setup.id);
  await canvas.press('Control+a');
  const complete = await clipboardEvent(canvas, 'copy');
  expect(complete.handled).toBe(true);
  await openBoard(page, completeId);
  expect((await clipboardEvent(canvas, 'paste', complete.entries)).handled).toBe(true);
  await expect.poll(() => relay.held.length).toBe(setup.objects.length);
  const hand = button(page, 'Déplacer la vue (H)');
  await hand.click();
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await relay.disconnect();
  await expect.poll(() => relay.attempts.length).toBe(2);
  const [first, retry] = relay.attempts;
  expect(retry.number).toBeGreaterThan(first.number);
  expect(retry.message).toEqual(first.message);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const { objects, revision } = await boardState(page, completeId);
  expect(objects).toHaveLength(setup.objects.length);
  expect(revision).toBe(beforePaste.revision + setup.objects.length);
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  const originalIds = new Set(setup.objects.map(({ id }) => id));
  expect(objects.every(({ id }) => !originalIds.has(id))).toBe(true);
  const copied = original => objects.find(object => object.text === original.text);
  expect(copied(setup.source)).toMatchObject({
    frameParentId: copied(setup.second).id,
    prototypeBranch: {
      checkboxId: copied(setup.reminder).id, andCheckboxId: copied(setup.delivery).id,
      checkedTargetId: copied(setup.checked).id, uncheckedTargetId: copied(setup.fallback).id,
    },
  });
  expect(copied(setup.reminder)).toMatchObject({ prototypeControl: 'checkbox', frameParentId: copied(setup.first).id });
  expect(copied(setup.delivery)).toMatchObject({ prototypeControl: 'checkbox', frameParentId: copied(setup.second).id });

  await openBoard(page, setup.id, '#object=' + setup.source.id);
  await showObjectProperties(page);
  await expect(inspector(page)).toBeVisible();
  const partial = await clipboardEvent(canvas, 'copy');
  expect(partial.handled).toBe(true);
  await openBoard(page, partialId);
  expect((await clipboardEvent(canvas, 'paste', partial.entries)).handled).toBe(true);
  await expect.poll(async () => (await boardState(page, partialId)).objects.length).toBe(1);
  const [loneButton] = (await boardState(page, partialId)).objects;
  expect(loneButton.text).toBe(setup.source.text);
  expect(loneButton.id).not.toBe(setup.source.id);
  expect(loneButton.prototypeBranch ?? null).toBeNull();
  expect(loneButton.prototypeTargetId ?? null).toBeNull();
  expect(await boardState(page, setup.id)).toEqual(before);
});
