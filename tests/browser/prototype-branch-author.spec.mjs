import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

async function seed(owner, { conditional = false } = {}) {
  const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 270, text: 'Choisir une option' };
  const unchecked = { ...first, id: randomUUID(), x: 540, text: 'Sans notification' };
  const checked = { ...first, id: randomUUID(), x: 1080, text: 'Avec notification' };
  const checkbox = { id: randomUUID(), type: 'rect', x: 40, y: 50, w: 170, h: 60,
    text: 'Recevoir un rappel', prototypeControl: 'checkbox', frameParentId: first.id };
  const source = { id: randomUUID(), type: 'rect', x: 40, y: 135, w: 170, h: 60,
    text: 'Continuer', frameParentId: first.id,
    ...(conditional ? { prototypeBranch: { checkboxId: checkbox.id, checkedTargetId: checked.id, uncheckedTargetId: unchecked.id } }
      : { prototypeTargetId: unchecked.id }) };
  const imported = await owner.request.post('/api/boards/import', {
    data: { name: 'Parcours de création', objects: [first, unchecked, checked, checkbox, source] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  return { boardId: board.id, source, first, checkbox, checked, unchecked };
}

async function routing(owner, seed) {
  const response = await owner.request.get(`/api/boards/${seed.boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  const object = objects.find(item => item.id === seed.source.id);
  return { revision, targetId: object.prototypeTargetId ?? null, branch: object.prototypeBranch ?? null };
}

function inspector(page) {
  return page.getByRole('group', { name: 'Interaction du prototype', exact: true });
}

async function openSource(page, seed) {
  await page.goto(`/?board=${seed.boardId}#object=${seed.source.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  await expect(inspector(page)).toBeVisible();
}

async function completeBranchForm(group, seed) {
  await expect(group.getByRole('combobox', { name: 'Écran si décochée', exact: true })).toHaveValue(seed.unchecked.id);
  await group.getByRole('combobox', { name: 'Case à vérifier', exact: true }).selectOption(seed.checkbox.id);
  await group.getByRole('combobox', { name: 'Écran si cochée', exact: true }).selectOption(seed.checked.id);
}

async function observeInterruptedSave(page, seed, holdAt) {
  const snapshots = [];
  const attempts = [];
  const heldReplies = [];
  let connection = 0;
  let active;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${seed.boardId}/live`, downstream => {
    const number = ++connection;
    active = downstream;
    const upstream = downstream.connectToServer();
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'snapshot') snapshots.push({ number, revision: message.revision, scope: message.draftScope });
      if (holdAt === 'reply' && number === 1 && attempts.length) {
        const firstId = attempts[0].id;
        if ((message.type === 'op' && message.op.id === firstId) || (message.type === 'ack' && message.opId === firstId)) {
          heldReplies.push(firstId);
          return;
        }
        if (message.type === 'ops' && message.operations.some(entry => entry.op.id === firstId)) {
          heldReplies.push(firstId);
          const operations = message.operations.filter(entry => entry.op.id !== firstId);
          if (operations.length) downstream.send(JSON.stringify({ ...message, operations }));
          return;
        }
      }
      downstream.send(wire);
    });
    downstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const op = message.type === 'op' ? message.op : undefined;
      if (op?.kind === 'update' && op.objectId === seed.source.id && Object.hasOwn(op.patch, 'prototypeBranch')) {
        attempts.push({ number, id: op.id });
        if (holdAt === 'request' && number === 1) return;
      }
      upstream.send(wire);
    });
  });
  return { snapshots, attempts, heldReplies,
    disconnect: () => active.close({ code: 4001, reason: 'Lien de recette interrompu' }) };
}

test('the inspector converts a direct link to a conditional one and back in single revisions', async ({ page, browser, baseURL }) => {
  const viewerContext = await browser.newContext({ baseURL });
  try {
    const viewer = await viewerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Autrice de prototype'), registerByApi(viewer, 'Lectrice du scénario')]);
    const setup = await seed(page);
    await grantByApi(page, setup.boardId, email, 'viewer');
    await openSource(page, setup);
    const group = inspector(page);
    const direct = group.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
    const create = group.getByRole('button', { name: 'Ajouter une condition', exact: true });
    await expect(direct).toHaveValue(setup.unchecked.id);
    const before = await routing(page, setup);

    await create.click();
    await expect(group.getByRole('combobox', { name: 'Case à vérifier', exact: true })).toBeFocused();
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeDisabled();
    await completeBranchForm(group, setup);
    await group.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(create).toBeFocused();
    expect(await routing(page, setup)).toEqual(before);

    await create.click();
    await completeBranchForm(group, setup);
    await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 1,
      targetId: null,
      branch: { checkboxId: setup.checkbox.id, checkedTargetId: setup.checked.id, uncheckedTargetId: setup.unchecked.id },
    });
    await expect(group.getByRole('button', { name: 'Modifier la condition', exact: true })).toBeFocused();
    await expect(direct).toHaveCount(0);

    await openSource(viewer, setup);
    const readOnly = inspector(viewer);
    await expect(readOnly.getByText('Cochée · Avec notification', { exact: true })).toBeVisible();
    await expect(readOnly.getByText('Décochée · Sans notification', { exact: true })).toBeVisible();
    await expect(readOnly.getByRole('button', { name: 'Modifier la condition', exact: true })).toHaveCount(0);
    await expect(readOnly.getByRole('button', { name: 'Relier sur le canevas', exact: true })).toHaveCount(0);

    await group.getByRole('button', { name: 'Revenir au lien direct', exact: true }).click();
    await expect(group.getByRole('combobox', { name: 'Écran du lien direct', exact: true })).toHaveValue(setup.unchecked.id);
    await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 2, targetId: setup.unchecked.id, branch: null,
    });
    await expect(direct).toHaveValue(setup.unchecked.id);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 3, targetId: null,
      branch: { checkboxId: setup.checkbox.id, checkedTargetId: setup.checked.id, uncheckedTargetId: setup.unchecked.id },
    });
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(() => routing(page, setup)).toEqual({
      revision: before.revision + 4, targetId: setup.unchecked.id, branch: null,
    });
  } finally { await viewerContext.close(); }
});

test('an inspector draft cannot overwrite a direct link changed remotely', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  let peer;
  try {
    const editor = await editorContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire du lien'), registerByApi(editor, 'Éditeur distant')]);
    const setup = await seed(page);
    await grantByApi(page, setup.boardId, email, 'editor');
    await openSource(page, setup);
    const before = await routing(page, setup);
    const group = inspector(page);
    await group.getByRole('button', { name: 'Ajouter une condition', exact: true }).click();
    await completeBranchForm(group, setup);
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeEnabled();

    const cookie = (await editorContext.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    peer = connectBoard(baseURL, setup.boardId, cookie);
    const { draftScope, board } = await peer.next(message => message.type === 'snapshot');
    expect(board.role).toBe('editor');
    const change = { id: randomUUID(), kind: 'update', objectId: setup.source.id,
      patch: { prototypeTargetId: setup.checked.id }, expectedPrototypeTargetId: setup.unchecked.id };
    peer.send({ type: 'op', op: change, draftScope });
    expect(await peer.next(message => message.op?.id === change.id || message.opId === change.id)).toMatchObject({
      type: 'op', op: { id: change.id, patch: { prototypeTargetId: setup.checked.id } },
    });
    await expect(group.getByRole('alert')).toContainText('La liaison a changé.');
    await expect(group.getByRole('button', { name: 'Appliquer', exact: true })).toBeDisabled();
    await group.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(group.getByRole('combobox', { name: 'Écran cible du prototype', exact: true })).toHaveValue(setup.checked.id);
    expect(await routing(page, setup)).toEqual({ revision: before.revision + 1, targetId: setup.checked.id, branch: null });
  } finally {
    await peer?.close();
    await editorContext.close();
  }
});

test('a replaced button with the same rule cannot use an inspector draft from its earlier incarnation', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  let peer;
  try {
    const editor = await editorContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Autrice de la condition'), registerByApi(editor, 'Éditeur du remplacement')]);
    const setup = await seed(page, { conditional: true });
    await grantByApi(page, setup.boardId, email, 'editor');
    const replacement = { ...setup.source, text: 'Continuer avec le nouveau bouton' };
    const deletion = { id: randomUUID(), kind: 'delete', objectId: setup.source.id };
    const creation = { id: randomUUID(), kind: 'create', object: replacement };
    const ids = new Set([deletion.id, creation.id]);
    const delivered = [];
    const path = `/api/boards/${setup.boardId}/live`;
    await page.routeWebSocket(url => url.pathname === path, downstream => {
      const upstream = downstream.connectToServer();
      upstream.onMessage(wire => {
        const message = JSON.parse(String(wire));
        if (message.type === 'op' && ids.has(message.op.id)) {
          delivered.push(message);
          if (delivered.length === 2) downstream.send(JSON.stringify({ type: 'ops', operations: delivered }));
        } else downstream.send(wire);
      });
    });

    await openSource(page, setup);
    const before = await routing(page, setup);
    expect(before.branch).toEqual(setup.source.prototypeBranch);
    const group = inspector(page);
    const apply = group.getByRole('button', { name: 'Appliquer', exact: true });
    await group.getByRole('button', { name: 'Modifier la condition', exact: true }).click();
    await group.getByRole('combobox', { name: 'Écran si cochée', exact: true }).selectOption(setup.first.id);
    await expect(apply).toBeEnabled();

    const cookie = (await editorContext.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join('; ');
    peer = connectBoard(baseURL, setup.boardId, cookie);
    const { board, draftScope } = await peer.next(message => message.type === 'snapshot');
    expect(board.role).toBe('editor');
    for (const [index, op] of [deletion, creation].entries()) {
      peer.send({ type: 'op', op, draftScope });
      expect(await peer.next(message => message.op?.id === op.id || message.opId === op.id)).toMatchObject({
        type: 'op', op, revision: before.revision + index + 1,
      });
    }
    await expect.poll(() => delivered.map(message => message.op.id)).toEqual([deletion.id, creation.id]);
    await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(replacement.text);
    await expect.poll(async () => await apply.count() > 0 && await apply.isEnabled(),
      { message: 'The old draft must close or become inapplicable on the new incarnation' }).toBe(false);
    expect(await routing(page, setup)).toEqual({ ...before, revision: before.revision + 2 });
  } finally {
    await peer?.close();
    await editorContext.close();
  }
});

test('Escape and Cancel from returning to a direct link restore its initiating button', async ({ page }) => {
  await registerByApi(page, 'Autrice du lien direct');
  const setup = await seed(page, { conditional: true });
  await openSource(page, setup);
  const before = await routing(page, setup);
  const group = inspector(page);
  const trigger = group.getByRole('button', { name: 'Revenir au lien direct', exact: true });
  const target = group.getByRole('combobox', { name: 'Écran du lien direct', exact: true });
  for (const cancel of ['Escape', 'Annuler']) {
    await trigger.press('Enter');
    await expect(target).toBeFocused();
    await expect(target).toHaveValue(setup.unchecked.id);
    await target.selectOption(setup.checked.id);
    if (cancel === 'Escape') await target.press('Escape');
    else await group.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(target).toHaveCount(0);
    await expect.soft(trigger, `Focus after ${cancel}`).toBeFocused({ timeout: 1_500 });
    expect(await routing(page, setup)).toEqual(before);
  }
});

test('a guarded inspector save interrupted before delivery does not replay after reconnection', async ({ page }) => {
  await registerByApi(page, 'Autrice de la liaison interrompue');
  const setup = await seed(page);
  const { snapshots, attempts, disconnect } = await observeInterruptedSave(page, setup, 'request');

  await openSource(page, setup);
  const before = await routing(page, setup);
  const group = inspector(page);
  await group.getByRole('button', { name: 'Ajouter une condition', exact: true }).click();
  await completeBranchForm(group, setup);
  await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
  const pending = group.getByRole('button', { name: 'Enregistrement…', exact: true });
  await expect(pending).toBeDisabled();
  await expect.poll(() => attempts.length).toBe(1);
  const first = attempts[0];
  expect(first.number).toBe(1);
  expect(await routing(page, setup)).toEqual(before);

  await disconnect();
  await expect.poll(() => snapshots.length).toBeGreaterThan(1);
  expect(snapshots[1].number).toBe(2);
  expect(snapshots[1].revision).toBe(before.revision);
  expect(Boolean(snapshots[0].scope && snapshots[0].scope === snapshots[1].scope)).toBe(true);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect(pending).toHaveCount(0);
  expect.soft(attempts).toEqual([first]);
  expect(await routing(page, setup)).toEqual(before);
});

test('a confirmed inspector save with a lost reply is read without replay after reconnection', async ({ page }) => {
  await registerByApi(page, 'Autrice de la liaison confirmée');
  const setup = await seed(page);
  const { snapshots, attempts, heldReplies, disconnect } = await observeInterruptedSave(page, setup, 'reply');
  await openSource(page, setup);
  const before = await routing(page, setup);
  const group = inspector(page);
  await group.getByRole('button', { name: 'Ajouter une condition', exact: true }).click();
  await completeBranchForm(group, setup);
  await group.getByRole('button', { name: 'Appliquer', exact: true }).click();
  const pending = group.getByRole('button', { name: 'Enregistrement…', exact: true });
  await expect.poll(() => attempts.length).toBe(1);
  const first = attempts[0];
  expect(first.number).toBe(1);
  await expect.poll(() => heldReplies).toContain(first.id);
  const confirmed = { revision: before.revision + 1, targetId: null,
    branch: { checkboxId: setup.checkbox.id, checkedTargetId: setup.checked.id, uncheckedTargetId: setup.unchecked.id } };
  await expect.poll(() => routing(page, setup)).toEqual(confirmed);
  await expect(pending).toBeDisabled();

  await disconnect();
  await expect.poll(() => snapshots.length).toBeGreaterThan(1);
  expect(snapshots[1].number).toBe(2);
  expect(snapshots[1].revision).toBe(confirmed.revision);
  expect(Boolean(snapshots[0].scope && snapshots[0].scope === snapshots[1].scope)).toBe(true);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect(pending).toHaveCount(0);
  const cancel = group.getByRole('button', { name: 'Annuler', exact: true });
  if (await cancel.isVisible()) await cancel.click();
  await expect(group.getByText('Cochée · Avec notification', { exact: true })).toBeVisible();
  await expect(group.getByText('Décochée · Sans notification', { exact: true })).toBeVisible();
  expect(await routing(page, setup)).toEqual(confirmed);
  expect(attempts).toEqual([first]);
});
